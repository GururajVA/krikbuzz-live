import { randomBytes, randomUUID } from 'node:crypto';
import {
  leaderboardResponseSchema,
  predictionResponseSchema,
  predictionWindowsResponseSchema,
  type DeliveryOutcome,
} from '@krikbuzz/shared';
import request from 'supertest';
import { afterAll, afterEach, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/auth/middleware.js';
import { createMatchesRouter } from '../src/matches/router.js';
import { advanceMatch, DELIVERY_INTERVAL_MS } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { settleNextPredictionWindow } from '../src/predictions/settlement.js';
import {
  collect,
  createTestMatch,
  matchSocketUrl,
  startTestService,
  testServices,
  until,
} from '../test-support/realtime.js';

const services = testServices();
const database = createDatabase(services.databaseUrl);
const secret = randomBytes(32).toString('base64url');
const app = createApp({
  logger: createLogger('predictions-test', 'silent'),
  corsOrigins: [],
  checkReadiness: async () => ({ postgres: 'ok', redis: 'ok' }),
  matchesRouter: createMatchesRouter(database, secret),
});
const fixtures: Awaited<ReturnType<typeof createTestMatch>>[] = [];
const users: string[] = [];
const dot: DeliveryOutcome = {
  kind: 'legal',
  runningRuns: 0,
  source: 'bat',
  boundary: 0,
  dismissal: null,
};

afterAll(async () => database.$disconnect());
afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.remove();
  await database.user.deleteMany({ where: { id: { in: users.splice(0) } } });
});

async function fixture() {
  const match = await createTestMatch(database);
  fixtures.push(match);
  const endpoint = `/api/matches/${match.publicId}`;
  let clock = Date.now();
  return {
    ...match,
    endpoint,
    async windows() {
      return predictionWindowsResponseSchema.parse(
        (await request(app).get(`${endpoint}/predictions`).expect(200)).body,
      );
    },
    async leaderboard() {
      return leaderboardResponseSchema.parse(
        (await request(app).get(`${endpoint}/leaderboard`).expect(200)).body,
      );
    },
    async ball(generate: NonNullable<Parameters<typeof advanceMatch>[2]>['generate'] = () => dot) {
      const now = new Date(clock);
      clock += DELIVERY_INTERVAL_MS;
      const result = await advanceMatch(database, match.publicId, { now: () => now, generate });
      if (result.status !== 'committed') throw new Error('Expected fixture ball commit.');
      return result.ball;
    },
  };
}

async function fan(name: string, role: 'admin' | 'fan' = 'fan') {
  const user = await database.user.create({
    data: {
      name,
      email: `predict-${randomUUID()}@example.test`,
      passwordHash: 'test-fixture',
      role,
    },
  });
  users.push(user.id);
  return { ...user, authorization: `Bearer ${signAccessToken(user.id, secret)}` };
}

function post(
  endpoint: string,
  user: Awaited<ReturnType<typeof fan>>,
  bucket: string,
  innings: number,
  over: number,
  window?: string,
) {
  const call = request(app)
    .post(`${endpoint}/predictions`)
    .set('Authorization', user.authorization)
    .send({ innings, over, bucket });
  return window ? call.set('If-Match', `"${window}"`) : call;
}

test('advertises the next slot, admits only fans, and enforces unique simultaneous predictions', async () => {
  const match = await fixture();
  const [viewer, admin] = await Promise.all([fan('Viewer'), fan('Admin', 'admin')]);
  const available = await match.windows();
  expect(available.windows.map(({ cycle, innings, over }) => [cycle, innings, over])).toEqual([
    [1, 1, 1],
    [1, 2, 1],
    [2, 1, 1],
  ]);
  await request(app)
    .post(`${match.endpoint}/predictions`)
    .send({ innings: 1, over: 1, bucket: '0-5' })
    .expect(401);
  await post(match.endpoint, admin, '0-5', 1, 1).expect(403);
  await post(match.endpoint, viewer, '11-15', 1, 1).expect(400);
  await post(match.endpoint, viewer, '0-5', 1, 5)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_NOT_OPEN'));

  const predictions = await Promise.all([
    post(match.endpoint, viewer, '0-5', 1, 1),
    post(match.endpoint, viewer, '11+', 1, 1),
  ]);
  expect(predictions.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(predictions.find(({ status }) => status === 409)?.body.error.code).toBe(
    'DUPLICATE_PREDICTION',
  );
  const accepted = predictionResponseSchema.parse(
    predictions.find(({ status }) => status === 201)?.body,
  ).prediction;
  expect(accepted.window).toEqual(available.windows[0]);
  expect(
    await database.prediction.count({ where: { windowId: accepted.window.id, userId: viewer.id } }),
  ).toBe(1);
  expect((await match.windows()).picks).toHaveLength(0);
  const own = await request(app)
    .get(`${match.endpoint}/predictions`)
    .set('Authorization', viewer.authorization)
    .expect(200);
  expect(predictionWindowsResponseSchema.parse(own.body).picks.map(({ id }) => id)).toEqual([
    accepted.id,
  ]);
});

test('serializes a submission racing the first wide and keeps the next over open during play', async () => {
  const match = await fixture();
  const [racer, other] = await Promise.all([fan('Racer'), fan('Other')]);
  const opening = (await match.windows()).windows[0]!;
  const [response, ball] = await Promise.all([
    post(match.endpoint, racer, '6-10', 1, 1),
    match.ball(() => ({ ...dot, kind: 'wide' })),
  ]);
  expect([201, 409]).toContain(response.status);
  expect(ball.delivery).toMatchObject({ over: 1, kind: 'wide', legalBallInOver: 0 });
  expect(
    await database.predictionWindow.findUniqueOrThrow({ where: { id: opening.id } }),
  ).toMatchObject({ lockedAt: expect.any(Date), status: 'locked' });
  expect(await database.prediction.count({ where: { windowId: opening.id } })).toBe(
    Number(response.status === 201),
  );
  await post(match.endpoint, other, '11+', 1, 1, opening.id)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_LOCKED'));
  await post(match.endpoint, other, '11+', 1, 1)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_LOCKED'));
  const next = (await match.windows()).windows.find(
    ({ innings, over, cycle }) => cycle === 1 && innings === 1 && over === 2,
  )!;
  await post(match.endpoint, other, '0-5', 1, 2, next.id).expect(201);
  for (let i = 0; i < 6; i++) await match.ball();
  const second = await match.ball();
  expect(second.delivery.over).toBe(2);
  expect(Date.parse(second.occurredAt) - Date.parse(ball.occurredAt)).toBe(
    7 * DELIVERY_INTERVAL_MS,
  );
});

test('settles concurrent jobs once, includes extras, and ranks tied fans deterministically', async () => {
  const match = await fixture();
  const players = await Promise.all([fan('Low'), fan('Middle'), fan('High')]);
  const first = (await match.windows()).windows[0]!;
  for (const [index, bucket] of ['0-5', '6-10', '11+'].entries())
    await post(match.endpoint, players[index]!, bucket, 1, 1).expect(201);
  await match.ball(() => ({ ...dot, kind: 'wide' }));
  await match.ball(() => ({ ...dot, kind: 'no_ball' }));
  for (const [index, bucket] of ['11+', '6-10', '0-5'].entries())
    await post(match.endpoint, players[index]!, bucket, 1, 2).expect(201);
  for (let i = 0; i < 6; i++) await match.ball(() => ({ ...dot, runningRuns: i === 5 ? 0 : 1 }));
  await post(match.endpoint, players[0]!, '0-5', 1, 1)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_LOCKED'));
  const attempts = await Promise.all(
    Array.from({ length: 5 }, () => settleNextPredictionWindow(database, first.id)),
  );
  expect(attempts.filter(Boolean)).toHaveLength(1);
  expect(await settleNextPredictionWindow(database, first.id)).toBeNull();
  await post(match.endpoint, players[0]!, '0-5', 1, 1)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_LOCKED'));
  const standings = (await match.leaderboard()).leaderboard;
  expect(Object.fromEntries(standings.map(({ name, points }) => [name, points]))).toEqual({
    Low: 3,
    Middle: 10,
    High: 3,
  });
  expect(
    await database.predictionWindow.findUniqueOrThrow({ where: { id: first.id } }),
  ).toMatchObject({ runs: 7, status: 'settled' });

  for (let i = 0; i < 6; i++) await match.ball();
  const second = await database.predictionWindow.findFirstOrThrow({
    where: { matchId: match.id, cycle: 1n, innings: 1, over: 2 },
  });
  await settleNextPredictionWindow(database, second.id);
  const board = (await match.leaderboard()).leaderboard;
  expect(
    board.map(({ points, rank, correctPredictions, settledPredictions, accuracy }) => [
      points,
      rank,
      correctPredictions,
      settledPredictions,
      accuracy,
    ]),
  ).toEqual([
    [13, 1, 1, 2, 50],
    [13, 1, 1, 2, 50],
    [3, 3, 0, 2, 0],
  ]);
  expect(board.slice(0, 2).map(({ userId }) => userId)).toEqual(
    [players[1]!.id, players[2]!.id].sort(),
  );
  expect(
    await database.predictionSettlement.count({
      where: { prediction: { window: { matchId: match.id } } },
    }),
  ).toBe(6);
});

test('voids an incomplete chase and unplayed overs and keeps previous picks separate at rollover', async () => {
  const match = await fixture();
  const [viewer, evaluator] = await Promise.all([fan('Cycle fan'), fan('Evaluator fan')]);
  const [first, chase, preview] = (await match.windows()).windows;
  await post(match.endpoint, viewer, '0-5', 1, 1, first!.id).expect(201);
  await post(match.endpoint, viewer, '0-5', 2, 1, chase!.id).expect(201);
  await post(match.endpoint, viewer, '0-5', 1, 1, preview!.id).expect(201);
  for (let i = 0; i < 10; i++)
    await match.ball(({ state }) => ({
      ...dot,
      dismissal: { kind: 'bowled', batterId: state.strikerId!, fielderId: null },
    }));
  await settleNextPredictionWindow(database, first!.id);
  expect((await match.leaderboard()).leaderboard[0]?.points).toBe(10);
  const unused = await database.predictionWindow.findFirstOrThrow({
    where: { matchId: match.id, cycle: 1n, innings: 1, over: 3 },
  });
  expect(unused.status).toBe('cancel_pending');
  await settleNextPredictionWindow(database, unused.id);
  expect(
    await database.predictionWindow.findUniqueOrThrow({ where: { id: unused.id } }),
  ).toMatchObject({ status: 'void' });
  await post(match.endpoint, viewer, '0-5', 1, 3, unused.id)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('STALE_PREDICTION_WINDOW'));

  const finish = await match.ball(() => ({ ...dot, kind: 'wide' }));
  expect(finish.scorecard.endReason).toBe('target');
  await settleNextPredictionWindow(database, chase!.id);
  expect(
    await database.predictionWindow.findUniqueOrThrow({ where: { id: chase!.id } }),
  ).toMatchObject({ status: 'void', runs: 1 });
  expect((await match.leaderboard()).leaderboard[0]?.settledPredictions).toBe(1);

  const opener = await post(match.endpoint, evaluator, '6-10', 1, 1).expect(201);
  expect(predictionResponseSchema.parse(opener.body).prediction.window).toEqual(preview);
  const rollover = await match.ball();
  expect(rollover.cycleId).not.toBe(finish.cycleId);
  expect(rollover.seq).toBe(finish.seq + 1);
  expect(await match.leaderboard()).toEqual({ cycle: 2, leaderboard: [] });
  await post(match.endpoint, viewer, '0-5', 1, 1, first!.id)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('STALE_PREDICTION_WINDOW'));
  await post(match.endpoint, evaluator, '6-10', 1, 1)
    .expect(409)
    .expect(({ body }) => expect(body.error.code).toBe('PREDICTION_LOCKED'));
  const open = (await match.windows()).windows.find(
    ({ innings, over, cycle }) => cycle === 2 && innings === 1 && over === 2,
  )!;
  const results = await Promise.all([
    post(match.endpoint, evaluator, '0-5', 1, 2),
    post(match.endpoint, evaluator, '11+', 1, 2),
  ]);
  expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(results.find(({ status }) => status === 409)?.body.error.code).toBe(
    'DUPLICATE_PREDICTION',
  );
  const accepted = predictionResponseSchema.parse(
    results.find(({ status }) => status === 201)?.body,
  );
  expect(accepted.prediction.window).toEqual(open);
  const rows = await database.prediction.findMany({
    where: { userId: evaluator.id, window: { matchId: match.id, innings: 1, over: 2 } },
    select: { windowId: true },
  });
  expect(rows).toEqual([{ windowId: open.id }]);
  await post(match.endpoint, viewer, '6-10', 1, 2, open.id).expect(201);
});

test('pushes settlement and leaderboard revision to subscribers on two API processes', async () => {
  const match = await fixture();
  const viewer = await fan('Live fan');
  const config = { ...services, prefix: `predictions-${randomUUID()}` };
  const processes: Awaited<ReturnType<typeof startTestService>>[] = [];
  const connections: ReturnType<typeof collect>[] = [];
  try {
    for (const service of ['server', 'server', 'relay'] as const)
      processes.push(await startTestService(service, config));
    for (const api of processes.slice(0, 2))
      connections.push(collect(matchSocketUrl(api.port, match.publicId, 0)));
    await Promise.all(connections.map(({ ready }) => ready));
    await post(match.endpoint, viewer, '0-5', 1, 1).expect(201);
    for (let i = 0; i < 6; i++) await match.ball();
    await until(
      () =>
        connections.every(
          ({ messages, updates }) => messages.length === 6 && updates.length === 2,
        ) || undefined,
    );
    for (const connection of connections) {
      expect(connection.messages.map(({ seq }) => seq)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(connection.updates).toEqual([
        {
          type: 'prediction_settlement',
          revision: 1,
          matchId: match.publicId,
          cycle: 1,
          innings: 1,
          over: 1,
          status: 'settled',
          runs: 0,
          actualBucket: '0-5',
        },
        { type: 'leaderboard_update', revision: 1, matchId: match.publicId, cycle: 1 },
      ]);
    }
    const response = await fetch(
      `http://127.0.0.1:${processes[1]!.port}${match.endpoint}/leaderboard`,
    );
    expect(response.status).toBe(200);
    expect(leaderboardResponseSchema.parse(await response.json()).leaderboard[0]).toMatchObject({
      name: 'Live fan',
      points: 10,
      rank: 1,
      accuracy: 100,
    });
  } finally {
    for (const client of connections) client.socket.terminate();
    await Promise.all(processes.map((service) => service.stop()));
  }
}, 35_000);
