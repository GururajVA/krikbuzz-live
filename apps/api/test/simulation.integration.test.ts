import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import {
  ballEventSchema,
  deliveryOutcomeSchema,
  inningsStateSchema,
  matchesResponseSchema,
  type DeliveryOutcome,
} from '@krikbuzz/shared';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { z } from 'zod';
import { seedDemoFixture } from '../prisma/demo-fixture.js';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/auth/middleware.js';
import type { GeneratorInput } from '../src/matches/generator.js';
import { createMatchesRouter } from '../src/matches/router.js';
import { applyDelivery, startInnings } from '../src/matches/scoring.js';
import { advanceMatch, DELIVERY_INTERVAL_MS } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { removeTestPredictions } from '../test-support/realtime.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
if (!databaseUrl)
  throw new Error('TEST_DATABASE_URL is required for the simulation integration suite.');
const database = createDatabase(databaseUrl);
const signingSecret = randomBytes(32).toString('base64url');
const app = createApp({
  logger: createLogger('simulation-test', 'silent'),
  corsOrigins: [],
  checkReadiness: async () => ({ postgres: 'ok', redis: 'ok' }),
  matchesRouter: createMatchesRouter(database, signingSecret),
});
const history = z.strictObject({ balls: z.array(ballEventSchema) });
const dot: DeliveryOutcome = {
  kind: 'legal',
  source: 'bat',
  runningRuns: 0,
  boundary: 0,
  dismissal: null,
};
const fixtureIds: string[] = [];
const userIds: string[] = [];

beforeAll(async () => {
  await seedDemoFixture(database);
});

afterAll(async () => {
  try {
    await database.$transaction(async (tx) => {
      await removeTestPredictions(tx, fixtureIds);
      const cycles = await tx.matchCycle.findMany({
        where: { matchId: { in: fixtureIds } },
        select: { id: true },
      });
      const cycleIds = cycles.map(({ id }) => id);
      await tx.matchEventOutbox.deleteMany({ where: { matchId: { in: fixtureIds } } });
      await tx.delivery.deleteMany({ where: { matchId: { in: fixtureIds } } });
      await tx.overState.deleteMany({ where: { innings: { cycleId: { in: cycleIds } } } });
      await tx.innings.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.cyclePlayer.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.cycleTeam.deleteMany({ where: { cycleId: { in: cycleIds } } });
      await tx.matchCycle.deleteMany({ where: { id: { in: cycleIds } } });
      await tx.match.deleteMany({ where: { id: { in: fixtureIds } } });
      await tx.user.deleteMany({ where: { id: { in: userIds } } });
    });
  } finally {
    await database.$disconnect();
  }
});

async function makeFixture() {
  const starter = await database.matchCycle.findFirstOrThrow({
    where: { ordinal: 1n, match: { publicId: 'demo' } },
    include: { teams: { include: { players: true } } },
  });
  const fixture = await database.match.create({
    data: {
      publicId: `m2-${randomUUID()}`,
      lastCycleOrdinal: 1n,
      cycles: {
        create: {
          ordinal: 1n,
          seed: starter.seed,
          rulesVersion: starter.rulesVersion,
          generatorVersion: starter.generatorVersion,
          teams: {
            create: starter.teams.map((team) => ({
              side: team.side,
              teamId: team.teamId,
              displayName: team.displayName,
              players: {
                create: team.players.map((player) => ({
                  playerId: player.playerId,
                  displayName: player.displayName,
                  battingOrder: player.battingOrder,
                  bowlingOrder: player.bowlingOrder,
                })),
              },
            })),
          },
        },
      },
    },
  });
  fixtureIds.push(fixture.id);
  return fixture;
}

test('serializes competing writers and the authorized manual endpoint on the same due slot', async () => {
  const fixture = await makeFixture();
  const now = new Date();
  const [attempts, admin] = await Promise.all([
    Promise.all(
      Array.from({ length: 5 }, () => advanceMatch(database, fixture.publicId, { now: () => now })),
    ),
    database.user.create({
      data: {
        email: `m2-${randomUUID()}@example.test`,
        name: 'Match admin',
        passwordHash: 'unusable-test-fixture',
        role: 'admin',
      },
    }),
  ]);
  userIds.push(admin.id);
  expect(attempts.filter(({ status }) => status === 'committed')).toHaveLength(1);
  expect(await database.delivery.count({ where: { matchId: fixture.id } })).toBe(1);

  const token = signAccessToken(admin.id, signingSecret);
  const endpoint = `/api/matches/${fixture.publicId}/simulate`;
  const nextDeliveryAt = new Date(now.getTime() + 60_000);
  await database.match.update({ where: { id: fixture.id }, data: { nextDeliveryAt } });
  await request(app).post(endpoint).expect(401);
  await request(app).post(endpoint).set('Authorization', `Bearer ${token}`).expect(200, {
    ball: null,
    nextDeliveryAt: nextDeliveryAt.toISOString(),
  });
  await database.match.update({ where: { id: fixture.id }, data: { nextDeliveryAt: now } });
  const result = await request(app)
    .post(endpoint)
    .set('Authorization', `Bearer ${token}`)
    .expect(200);
  expect(ballEventSchema.parse(result.body.ball)).toMatchObject({
    seq: 2,
    matchId: fixture.publicId,
  });
  expect(await database.matchEventOutbox.count({ where: { matchId: fixture.id } })).toBe(2);
});

test('rolls back the entire score, over and cursor when a scoped delivery write fails', async () => {
  const fixture = await makeFixture();
  const now = () => new Date();
  await expect(
    advanceMatch(database, fixture.publicId, {
      now,
      generate: ({ state }) => ({
        ...dot,
        dismissal: { kind: 'caught', batterId: state.strikerId!, fielderId: randomUUID() },
      }),
    }),
  ).rejects.toMatchObject({ code: 'P2003' });
  expect(await database.match.findUniqueOrThrow({ where: { id: fixture.id } })).toMatchObject({
    currentEventSeq: 0n,
    nextDeliveryAt: null,
  });
  expect(await database.innings.count({ where: { cycle: { matchId: fixture.id } } })).toBe(0);
  expect(await database.matchEventOutbox.count({ where: { matchId: fixture.id } })).toBe(0);
  expect(
    await advanceMatch(database, fixture.publicId, { now, generate: () => dot }),
  ).toMatchObject({ status: 'committed', ball: { seq: 1 } });
});

test('retains ascending complete history across multiple pages, innings and fixture rollover', async () => {
  const fixture = await makeFixture();
  // Advance a controlled clock without waiting between test deliveries.
  const startTime = Date.now();
  let time = startTime;
  const generate = ({ inningsNumber, state }: GeneratorInput): DeliveryOutcome => {
    if (inningsNumber === 2) return { ...dot, kind: 'wide' };
    // First innings ends on the over limit. The chasing side wins with a wide.
    // The second cycle mixes extras and runs for projection checks.
    if (time - startTime < 120 * DELIVERY_INTERVAL_MS) return dot;
    if (state.attempts % 4 === 0) return { ...dot, kind: 'wide' };
    if (state.attempts % 4 === 1) return { ...dot, kind: 'no_ball', boundary: 4 };
    if (state.attempts % 4 === 2) return { ...dot, runningRuns: 1 };
    return { ...dot, source: 'leg_bye', runningRuns: 2 };
  };
  const now = () => new Date(time);
  for (let seq = 1; seq <= 138; seq++) {
    expect(await advanceMatch(database, fixture.publicId, { now, generate })).toMatchObject({
      status: 'committed',
      ball: { seq },
    });
    time += DELIVERY_INTERVAL_MS;
  }

  const url = `/api/matches/${fixture.publicId}/balls`;
  const archived = history.parse((await request(app).get(`${url}?since=2`).expect(200)).body).balls;
  expect(archived.map((ball) => ball.seq)).toEqual(Array.from({ length: 136 }, (_, i) => i + 3));
  const [first, terminalChase, next] = [archived[117]!, archived[118]!, archived[119]!];
  expect(first).toMatchObject({
    seq: 120,
    innings: { number: 1, overs: '20.0' },
    scorecard: { endReason: 'overs' },
  });
  expect(terminalChase).toMatchObject({
    seq: 121,
    cycleId: first.cycleId,
    innings: { number: 2, overs: '0.0' },
    result: { kind: 'wickets', winner: 'AWAY', margin: 10 },
  });
  expect(next.cycleId).not.toBe(first.cycleId);
  expect(new Set([first.inningsId, terminalChase.inningsId, next.inningsId]).size).toBe(3);
  expect(next).toMatchObject({ seq: 122, innings: { number: 1, battingSide: 'AWAY' } });
  await request(app).get(`${url}?since=138`).expect(200, { balls: [] });
  await request(app).get(`${url}?since=-1`).expect(400);
  await request(app).get(`${url}?since=1&since=2`).expect(400);
  await request(app).get('/api/matches/nonexistent/balls').expect(404);
  const listing = matchesResponseSchema.parse(
    (await request(app).get('/api/matches').expect(200)).body,
  );
  expect(listing.matches.find((match) => match.id === fixture.publicId)?.latestBall).toEqual(
    archived.at(-1),
  );
  expect(await database.matchEventOutbox.count({ where: { matchId: fixture.id } })).toBe(138);

  const saved = await database.innings.findUniqueOrThrow({
    where: { id: next.inningsId },
    include: { overs: true },
  });
  const stored = await database.delivery.findMany({
    where: { inningsId: saved.id },
    orderBy: { attempt: 'asc' },
  });
  const projected = inningsStateSchema.parse(saved.state);
  const unplayedNames = (players: { id: string; name: string }[]) =>
    players.map(({ id, name }) => ({ id, name }));
  const recalculated = stored.reduce(
    (state, ball) =>
      applyDelivery(
        state,
        deliveryOutcomeSchema.parse({
          kind: ball.kind,
          source: ball.runSource,
          boundary: ball.boundary,
          runningRuns: ball.runningRuns,
          dismissal: ball.dismissalKind
            ? { kind: ball.dismissalKind, batterId: ball.dismissedId, fielderId: ball.fielderId }
            : null,
        }),
      ).state,
    startInnings(unplayedNames(projected.batters), unplayedNames(projected.bowlers), null),
  );
  expect(projected).toEqual(recalculated);
  expect(projected).toMatchObject({
    attempts: stored.length,
    runs: stored.reduce(
      (sum, ball) => sum + ball.runningRuns + ball.boundary + Number(ball.kind !== 'legal'),
      0,
    ),
    legalBalls: stored.filter((ball) => ball.kind === 'legal').length,
  });
  expect(saved.overs.reduce((runs, over) => runs + over.runs, 0)).toBe(projected.runs);
});

test('the simulator entry point delivers without a browser and resumes the same demo sequence after restart', async () => {
  const demo = await database.match.findUniqueOrThrow({ where: { publicId: 'demo' } });
  function startProcess() {
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/simulator.ts'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: { ...process.env, DATABASE_URL: databaseUrl, LOG_LEVEL: 'error' },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    const exit = once(child, 'exit');
    return async () => {
      child.kill();
      await exit;
    };
  }
  function ballsAfter(seq: bigint) {
    return database.delivery.findMany({
      where: { matchId: demo.id, seq: { gt: seq } },
      orderBy: { seq: 'asc' },
      select: { seq: true, occurredAt: true },
    });
  }
  const stop = startProcess();
  try {
    await expect
      .poll(async () => (await ballsAfter(demo.currentEventSeq)).length, { timeout: 12_000 })
      .toBeGreaterThanOrEqual(3);
  } finally {
    await stop();
  }
  const firstRun = await ballsAfter(demo.currentEventSeq);
  expect(firstRun.map(({ seq }) => seq)).toEqual(
    firstRun.map((_, index) => demo.currentEventSeq + BigInt(index + 1)),
  );
  for (let i = 1; i < firstRun.length; i++) {
    expect(
      firstRun[i]!.occurredAt.getTime() - firstRun[i - 1]!.occurredAt.getTime(),
    ).toBeLessThanOrEqual(3_000);
  }
  const cursor = firstRun.at(-1)!.seq;
  const restart = startProcess();
  try {
    await expect
      .poll(async () => (await ballsAfter(cursor)).length, { timeout: 8_000 })
      .toBeGreaterThanOrEqual(1);
    expect((await ballsAfter(cursor))[0]?.seq).toBe(cursor + 1n);
  } finally {
    await restart();
  }
});
