import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createFreeGroqAdmission } from '../src/ai/admission.js';
import { claimCommentaryBatch, processCommentaryBatch } from '../src/ai/jobs.js';
import { AIProviderError } from '../src/ai/provider.js';
import { createAIRunner } from '../src/ai/runtime.js';
import { createModerationService } from '../src/chat/moderation.js';
import { advanceMatch } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { closeRedisConnection, createRedisConnection } from '../src/platform/redis.js';
import { createTestMatch, testServices } from '../test-support/realtime.js';

const { databaseUrl, redisUrl } = testServices();
const database = createDatabase(databaseUrl);
const logger = createLogger('free-ai-test', 'silent');
const redis = createRedisConnection(redisUrl, 'api', logger);
const replica = createRedisConnection(redisUrl, 'api', logger);

beforeAll(() => Promise.all([redis.connect(), replica.connect()]));
afterAll(() =>
  Promise.all([database.$disconnect(), closeRedisConnection(redis), closeRedisConnection(replica)]),
);

function quota() {
  const prefix = `free-ai-${randomUUID()}`;
  const key = `${prefix}:ai:groq-free`;
  return {
    first: createFreeGroqAdmission(redis, prefix),
    second: createFreeGroqAdmission(replica, prefix),
    async age(keySuffix: string, seconds: number) {
      const fullKey = `${key}:day${keySuffix}`;
      const [now] = await redis.time();
      const members = await redis.zrange(fullKey, 0, -1);
      if (members.length)
        await redis.zadd(
          fullKey,
          ...members.flatMap((member) => [(Number(now) - seconds) * 1000, member]),
        );
    },
    async close() {
      await redis.del(
        `${key}:day`,
        `${key}:day:chat`,
        `${key}:day:ask`,
        `${key}:day:editorial`,
        `${key}:cooldown`,
      );
    },
  };
}

test('shares the rolling Free quota across processes while reserving capacity for chat and Ask', async () => {
  const { first, second, age, close } = quota();
  try {
    const requests = await Promise.all(
      Array.from({ length: 24 }, (_, index) => (index % 2 ? first : second).reserve('chat')),
    );
    expect(requests.filter(Boolean)).toHaveLength(8);
    expect(await second.reserve('ask')).toBe(false);

    await age('', 61);
    expect(await first.reserve('editorial')).toBe(true);
    expect(await second.reserve('editorial')).toBe(false);
    for (let call = 0; call < 14; call++) {
      await age(':editorial', 5_401);
      await age('', 61);
      expect(await second.reserve('editorial')).toBe(true);
    }
    await age(':editorial', 5_401);
    expect(await second.reserve('editorial')).toBe(false);
    expect(await first.reserve('chat')).toBe(true);
    await age('', 61);
    expect(await second.reserve('ask')).toBe(true);
    expect(await first.reserve('editorial')).toBe(false);

    await age('', 86_401);
    await age(':editorial', 86_401);
    expect(await first.reserve('editorial')).toBe(true);
  } finally {
    await close();
  }
});

test('a provider rate limit stops all Free workloads and scoring continues with labeled fallback', async () => {
  const { first, second, close } = quota();
  const match = await createTestMatch(database);
  try {
    let moderationCalls = 0;
    const moderate = createModerationService(
      {
        name: 'groq',
        async classify() {
          moderationCalls++;
          throw new AIProviderError('rate_limit', 120);
        },
      },
      logger,
      1000,
      1,
      () => first.reserve('chat'),
      first.cooldown,
    );
    await expect(moderate('First message')).rejects.toMatchObject({
      code: 'CHAT_MODERATION_UNAVAILABLE',
      statusCode: 503,
    });
    await expect(moderate('Second message')).rejects.toMatchObject({
      code: 'CHAT_MODERATION_UNAVAILABLE',
      statusCode: 503,
    });
    expect(moderationCalls).toBe(1);
    expect(await second.reserve('ask')).toBe(false);

    let networkAttempts = 0;
    const run = createAIRunner(
      {
        name: 'groq',
        model: 'controlled',
        async generate() {
          networkAttempts++;
          return {};
        },
      },
      logger,
      1_000,
      1,
      () => second.reserve('editorial'),
    );
    const now = new Date();
    const advance = (offset: number) =>
      advanceMatch(database, match.publicId, {
        intervalMs: 2_750,
        now: () => new Date(now.getTime() + offset),
      });
    expect(await advance(0)).toMatchObject({
      status: 'committed',
      ball: { seq: 1 },
      nextDeliveryAt: new Date(now.getTime() + 2_750),
    });
    expect(await advance(2_749)).toMatchObject({ status: 'idle' });
    const batch = await claimCommentaryBatch(database, 1, 0, false, match.id);
    expect(batch).toHaveLength(1);
    expect(await processCommentaryBatch(database, batch, run)).toMatchObject([
      { seq: 1, source: 'fallback', type: 'commentary' },
    ]);
    expect(networkAttempts).toBe(0);

    await database.intelligenceJob.update({
      where: { matchId_seq_kind: { matchId: match.id, seq: 1n, kind: 'commentary' } },
      data: { availableAt: new Date(0) },
    });
    expect(await claimCommentaryBatch(database, 1, 0, false, match.id)).toEqual([]);
    expect(await advance(2_750)).toMatchObject({ status: 'committed', ball: { seq: 2 } });
  } finally {
    await match.remove();
    await close();
  }
});
