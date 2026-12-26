import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, expect, test } from 'vitest';
import request from 'supertest';
import webPush from 'web-push';
import { createApp } from '../src/app.js';
import { signAccessToken } from '../src/auth/middleware.js';
import type { GeneratorInput } from '../src/matches/generator.js';
import { createMatchesRouter } from '../src/matches/router.js';
import { advanceMatch, DELIVERY_INTERVAL_MS } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { claimPush, deliverClaim, expandWicket } from '../src/push/worker.js';
import { createTestMatch, testServices } from '../test-support/realtime.js';

const database = createDatabase(testServices().databaseUrl);
const logger = createLogger('push-test', 'silent');
const config = { ...webPush.generateVAPIDKeys(), subject: 'mailto:notifications@example.test' };
const secret = randomBytes(32).toString('base64url');
const app = createApp({
  logger,
  corsOrigins: [],
  checkReadiness: async () => ({ postgres: 'ok', redis: 'ok' }),
  matchesRouter: createMatchesRouter(database, secret, undefined, undefined, config),
});
const fixtures: Awaited<ReturnType<typeof createTestMatch>>[] = [];
const users: string[] = [];
afterEach(async () => {
  for (const match of fixtures.splice(0)) await match.remove();
  await database.user.deleteMany({ where: { id: { in: users.splice(0) } } });
});
afterAll(async () => database.$disconnect());

async function fan() {
  const user = await database.user.create({
    data: {
      email: `push-${randomUUID()}@example.test`,
      name: 'Push fan fixture',
      passwordHash: 'test-only',
    },
  });
  users.push(user.id);
  return `Bearer ${signAccessToken(user.id, secret)}`;
}

function browserDevice() {
  return {
    deviceId: randomUUID(),
    subscription: {
      endpoint: `https://fcm.googleapis.com/fcm/send/test-${randomUUID()}`,
      expirationTime: null,
      keys: {
        p256dh: webPush.generateVAPIDKeys().publicKey,
        auth: randomBytes(16).toString('base64url'),
      },
    },
  };
}

async function fixture() {
  const match = await createTestMatch(database);
  fixtures.push(match);
  const path = `/api/matches/${match.publicId}/push`;
  let now = Date.now();
  return {
    ...match,
    path,
    async ball(wicket = false) {
      now += DELIVERY_INTERVAL_MS;
      const result = await advanceMatch(database, match.publicId, {
        now: () => new Date(now),
        generate: ({ state }: GeneratorInput) => ({
          kind: 'legal',
          runningRuns: 0,
          source: 'bat',
          boundary: 0,
          dismissal: wicket
            ? { kind: 'bowled', batterId: state.strikerId!, fielderId: null }
            : null,
        }),
      });
      if (result.status !== 'committed') throw new Error('Test delivery was not due');
      return result.ball;
    },
  };
}

test('preferences are authenticated, device-scoped and idempotent and expose only the public VAPID key', async () => {
  const match = await fixture();
  const registered = browserDevice();
  const [owner, other] = await Promise.all([fan(), fan()]);
  await request(app).get(match.path).query({ deviceId: registered.deviceId }).expect(401);
  await request(app).put(match.path).set('Authorization', owner).send(registered).expect(204);
  await request(app).put(match.path).set('Authorization', owner).send(registered).expect(204);
  await request(app).put(match.path).set('Authorization', other).send(registered).expect(409);
  const pref = () =>
    request(app)
      .get(match.path)
      .set('Authorization', owner)
      .query({ deviceId: registered.deviceId });
  await pref().expect(200, {
    publicKey: config.publicKey,
    subscribed: true,
    enabled: true,
    selectedMatch: match.publicId,
  });
  await request(app)
    .patch(match.path)
    .set('Authorization', owner)
    .send({ deviceId: registered.deviceId, enabled: false })
    .expect(204);
  await pref().expect(({ body }) => expect(body.enabled).toBe(false));
  await request(app)
    .delete(match.path)
    .set('Authorization', other)
    .query({ deviceId: registered.deviceId })
    .expect(204);
  await pref().expect(({ body }) => expect(body.subscribed).toBe(true));
  await request(app)
    .delete(match.path)
    .set('Authorization', owner)
    .query({ deviceId: registered.deviceId })
    .expect(204);
  await pref().expect(({ body }) => expect(body.subscribed).toBe(false));
  await request(app)
    .put(match.path)
    .set('Authorization', owner)
    .send({
      ...registered,
      subscription: { ...registered.subscription, expirationTime: Date.now() - 5_000 },
    })
    .expect(409);
});

test('queues and deduplicates committed wickets without blocking scores and drops expired provider endpoints', async () => {
  const match = await fixture();
  const registered = browserDevice();
  const [owner, paused] = await Promise.all([fan(), fan()]);
  await request(app).put(match.path).set('Authorization', owner).send(registered).expect(204);
  const other = browserDevice();
  await request(app).put(match.path).set('Authorization', paused).send(other).expect(204);
  await request(app)
    .patch(match.path)
    .set('Authorization', paused)
    .send({ deviceId: other.deviceId, enabled: false })
    .expect(204);
  await match.ball();
  expect(await database.pushWicket.count({ where: { matchId: match.id } })).toBe(0);
  const wicket = await match.ball(true);
  const scheduled = { matchId: match.id, seq: BigInt(wicket.seq) };
  expect(await database.pushWicket.count({ where: scheduled })).toBe(1);
  await Promise.all([expandWicket(database), expandWicket(database)]);
  while (await expandWicket(database)) {
    /* Drain any other committed events in the test database. */
  }
  expect(await database.pushAttempt.count({ where: scheduled })).toBe(1);
  const claims = await Promise.all([claimPush(database), claimPush(database)]);
  const [claim] = claims.filter((value) => value !== undefined);
  expect(claims.filter(Boolean)).toHaveLength(1);
  expect(claim?.matchId).toBe(match.id);
  let finish!: (status: number) => void;
  let started!: () => void;
  const sending = new Promise<number>((resolve) => {
    finish = resolve;
  });
  const providerStarted = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = deliverClaim(
    database,
    claim!,
    async (_endpoint, payload) => {
      expect(payload).toMatchObject({ type: 'wicket', matchId: match.publicId, seq: wicket.seq });
      expect(payload.text).toContain('is out.');
      started();
      return sending;
    },
    logger,
  );
  try {
    await providerStarted;
    expect((await match.ball()).seq).toBe(wicket.seq + 1);
  } finally {
    finish(201);
    await pending;
  }
  expect(
    await database.pushAttempt.findFirst({ where: scheduled, select: { outcome: true } }),
  ).toEqual({ outcome: 'accepted' });
  expect(await claimPush(database)).toBeUndefined();
  await match.ball(true);
  expect(await expandWicket(database)).toBe(true);
  const expired = await claimPush(database);
  expect(expired?.matchId).toBe(match.id);
  await deliverClaim(database, expired!, async () => 410, logger);
  expect(
    await database.pushSubscription.findUnique({
      where: { endpoint: registered.subscription.endpoint },
    }),
  ).toBeNull();
});
