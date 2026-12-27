import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { z } from 'zod';
import {
  createFreeGroqAdmission,
  freeGroqLimits,
  guardFreeGroqProvider,
} from '../src/ai/free-groq.js';
import {
  claimCommentaryBatch,
  processCommentaryBatch,
  startIntelligenceWorker,
} from '../src/ai/jobs.js';
import { createAIProvider, verifiedGroqModel, type AIRequest } from '../src/ai/provider.js';
import { createAIRunner } from '../src/ai/runtime.js';
import { createModerationProvider, createModerationService } from '../src/chat/moderation.js';
import { advanceMatch } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { closeRedisConnection, createRedisConnection } from '../src/platform/redis.js';
import {
  createTestMatch,
  dependencyFaultProxy,
  testServices,
  until,
} from '../test-support/realtime.js';

const { databaseUrl, redisUrl } = testServices();
const database = createDatabase(databaseUrl);
const logger = createLogger('free-ai-test', 'silent');
const redis = createRedisConnection(redisUrl, 'api', logger);
const replica = createRedisConnection(redisUrl, 'api', logger);

beforeAll(() => Promise.all([redis.connect(), replica.connect()]));
afterAll(() =>
  Promise.all([database.$disconnect(), closeRedisConnection(redis), closeRedisConnection(replica)]),
);

function quota(limits = freeGroqLimits) {
  const prefix = `free-ai-${randomUUID()}`;
  const key = `${prefix}:ai:groq-free`;
  return {
    prefix,
    first: createFreeGroqAdmission(redis, prefix, limits),
    second: createFreeGroqAdmission(replica, prefix, limits),
    async age(seconds: number, workload?: string) {
      const fullKey = `${key}:attempts`;
      const [now] = await redis.time();
      const cutoff = (Number(now) - seconds) * 1000;
      const changes: (string | number)[] = [];
      const entries = await redis.zrange(fullKey, 0, -1, 'WITHSCORES');
      for (let index = 0; index < entries.length; index += 2) {
        const member = entries[index]!;
        if (Number(entries[index + 1]) > cutoff && (!workload || member.startsWith(`${workload}|`)))
          changes.push(cutoff, member);
      }
      if (changes.length) await redis.zadd(fullKey, ...changes);
    },
    async close() {
      await redis.del(`${key}:attempts`, `${key}:metered`, `${key}:cooldown`);
    },
  };
}

test('shares the rolling Free quota across processes while reserving capacity for chat and Ask', async () => {
  const { first, second, age, close } = quota();
  try {
    const requests = await Promise.all(
      Array.from({ length: 24 }, (_, index) => (index % 2 ? first : second).reserve('chat', 200)),
    );
    expect(requests.filter(Boolean)).toHaveLength(8);
    expect(await second.reserve('ask', 200)).toBeUndefined();

    await age(61);
    expect(await first.reserve('commentary', 200)).toBeDefined();
    expect(await second.reserve('commentary', 200)).toBeUndefined();
    for (let call = 0; call < 9; call++) {
      await age(7_201, 'commentary');
      expect(await second.reserve('commentary', 200)).toBeDefined();
    }
    await age(7_201, 'commentary');
    expect(await second.reserve('commentary', 200)).toBeUndefined();
    for (let call = 0; call < 5; call++) {
      await age(14_401, 'summary');
      expect(await first.reserve('summary', 200)).toBeDefined();
    }
    await age(14_401, 'summary');
    expect(await second.reserve('summary', 200)).toBeUndefined();
    for (let call = 8; call < 65; call++) {
      await age(61, 'chat');
      expect(await first.reserve('chat', 200)).toBeDefined();
    }
    expect(await second.reserve('chat', 200)).toBeUndefined();
    for (let call = 0; call < 10; call++) {
      await age(61, 'ask');
      expect(await second.reserve('ask', 200)).toBeDefined();
    }
    expect(await first.reserve('ask', 200)).toBeUndefined();

    await age(86_401);
    expect(await first.reserve('commentary', 200)).toBeDefined();
  } finally {
    await close();
  }
});

test('shares token limits, reserves interactive capacity and reconciles daily charges only', async () => {
  const { first, second, age, close } = quota({
    ...freeGroqLimits,
    tokensPerMinute: 4_000,
    tokensPerDay: 10_000,
  });
  try {
    const reserved = await first.reserve('chat', 3_500);
    expect(reserved).toBeDefined();
    expect(await second.reserve('ask', 600)).toBeUndefined();
    await first.reconcile(reserved!, 1_000);
    expect(await second.reserve('ask', 600)).toBeUndefined();

    await age(61);
    expect(await second.reserve('ask', 600)).toBeDefined();
    expect(await first.reserve('ask', 1_500)).toBeUndefined(); // 2,000 daily Ask tokens.
    expect(await first.reserve('commentary', 1_300)).toBeDefined();
    expect(await first.reserve('summary', 200)).toBeUndefined(); // Leave half the minute for interaction.
    expect(await second.reserve('chat', 2_000)).toBeDefined();
    expect(await first.reserve('chat', 200)).toBeUndefined();
    await age(61);
    expect(await first.reserve('chat', 3_100)).toBeUndefined(); // 6,000 daily chat tokens.
    expect(await second.reserve('summary', 200)).toBeDefined();
  } finally {
    await close();
  }
});

const askRequest: AIRequest = {
  name: 'match_question_intent',
  instructions: 'Select a supported intent.',
  data: { question: 'Current score?' },
  schema: {},
};

test('a provider rate limit stops all Free workloads and scoring continues with labeled fallback', async () => {
  const { first, second, close } = quota();
  const match = await createTestMatch(database);
  try {
    const transport = vi.fn<typeof fetch>(
      async () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
    );
    const provider = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' }, transport)!;
    const guard = guardFreeGroqProvider(provider, first, logger, async () => {});
    const moderate = createModerationService(createModerationProvider(guard), logger, 3_000, 1);
    await expect(moderate('First message')).rejects.toMatchObject({
      code: 'CHAT_MODERATION_UNAVAILABLE',
      statusCode: 503,
    });
    await expect(moderate('Second message')).rejects.toMatchObject({
      code: 'CHAT_MODERATION_UNAVAILABLE',
      statusCode: 503,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    const secondGuard = guardFreeGroqProvider(provider, second, logger, async () => {});
    await expect(
      secondGuard.generate(askRequest, new AbortController().signal),
    ).rejects.toMatchObject({ reason: 'budget' });

    const run = createAIRunner(secondGuard, logger, 1_000, 1, async () => true);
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
    expect(await processCommentaryBatch(database, batch, run, true)).toMatchObject([
      { seq: 1, source: 'fallback', type: 'commentary' },
    ]);
    expect(transport).toHaveBeenCalledTimes(1);

    await database.intelligenceJob.update({
      where: { matchId_seq_kind: { matchId: match.id, seq: 1n, kind: 'commentary' } },
      data: { availableAt: new Date(0) },
    });
    expect(await claimCommentaryBatch(database, 1, 0, true, match.id)).toEqual([]);
    expect(
      await database.intelligenceJob.count({
        where: { matchId: match.id, kind: 'commentary', completedAt: null },
      }),
    ).toBe(0);
    expect(await advance(2_750)).toMatchObject({ status: 'committed', ball: { seq: 2 } });
  } finally {
    await match.remove();
    await close();
  }
});

test('generates a fresh batch but drains old deliveries without dispatching or requeuing fallback', async () => {
  const { first, close } = quota();
  const match = await createTestMatch(database);
  try {
    const provider = {
      name: 'groq',
      model: verifiedGroqModel,
      generate: vi.fn(async (request: AIRequest) => {
        expect(request.name).toBe('commentary_batch');
        return { lines: [{ seq: 2, emphasis: 'score' }] };
      }),
    };
    const run = createAIRunner(
      guardFreeGroqProvider(provider, first, logger, async () => {}),
      logger,
      3_000,
      1,
      async () => true,
    );
    const old = new Date(Date.now() - 180_000);
    expect(await advanceMatch(database, match.publicId, { now: () => old })).toMatchObject({
      status: 'committed',
      ball: { seq: 1 },
    });
    let jobs = await claimCommentaryBatch(database, 1, 0, false, match.id);
    expect(await processCommentaryBatch(database, jobs, run, true)).toMatchObject([
      { seq: 1, source: 'fallback' },
    ]);
    expect(provider.generate).not.toHaveBeenCalled();
    expect(await advanceMatch(database, match.publicId)).toMatchObject({
      status: 'committed',
      ball: { seq: 2 },
    });
    jobs = await claimCommentaryBatch(database, 1, 0, false, match.id);
    expect(await processCommentaryBatch(database, jobs, run, true)).toMatchObject([
      { seq: 2, source: 'generated' },
    ]);
    expect(provider.generate).toHaveBeenCalledTimes(1);
    expect(await claimCommentaryBatch(database, 1, 0, true, match.id)).toEqual([]);
  } finally {
    await match.remove();
    await close();
  }
});

test('counts an unexpectedly large measured response and pauses dispatch across workloads', async () => {
  const { first, second, close } = quota();
  try {
    const usage = { inputTokens: 1_500, outputTokens: 300 };
    const onAttempt = vi.fn(async () => {});
    const provider = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' }, async () =>
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: '{"intent":"score"}' } }],
        usage: { prompt_tokens: usage.inputTokens, completion_tokens: usage.outputTokens },
      }),
    )!;
    const run = createAIRunner(
      guardFreeGroqProvider(provider, first, logger, onAttempt),
      logger,
      3_000,
      1,
      async () => true,
    );
    expect(await run(askRequest, z.object({ intent: z.literal('score') }))).toEqual({
      ok: true,
      value: { intent: 'score' },
    });
    expect(onAttempt).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ usage }));
    expect(await second.reserve('chat', 500)).toBeUndefined();
  } finally {
    await close();
  }
});

test('keeps admitted requests on client restart and prevents dispatch during a Redis outage', async () => {
  const limits = { ...freeGroqLimits, requestsPerDay: 18 };
  const { prefix, close } = quota(limits);
  const match = await createTestMatch(database);
  const proxy = await dependencyFaultProxy(redisUrl, 6379);
  const firstClient = createRedisConnection(proxy.url, 'quota', logger);
  const restartedClient = createRedisConnection(proxy.url, 'quota', logger);
  const transport = vi.fn<typeof fetch>(async () =>
    Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '{"intent":"score"}' } }],
      usage: { prompt_tokens: 80, completion_tokens: 10 },
    }),
  );
  const provider = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' }, transport)!;
  const validIntent = z.object({ intent: z.literal('score') });
  const buildRunner = (client: typeof firstClient) => {
    const admission = createFreeGroqAdmission(client, prefix, limits);
    const model = guardFreeGroqProvider(provider, admission, logger, async () => {});
    return {
      admission,
      moderate: createModerationService(createModerationProvider(model), logger, 3_000, 1),
      run: createAIRunner(model, logger, 3_000, 1, async () => true),
    };
  };
  try {
    await firstClient.connect();
    const first = buildRunner(firstClient);
    expect(await first.run(askRequest, validIntent)).toEqual({
      ok: true,
      value: { intent: 'score' },
    });
    expect(await first.admission.reserve('commentary', 500)).toBeDefined();
    await closeRedisConnection(firstClient);

    await restartedClient.connect();
    const restarted = buildRunner(restartedClient);
    proxy.cut();
    await until(() => restartedClient.status !== 'ready' || undefined);
    await expect(restarted.moderate('Nice shot.')).rejects.toMatchObject({
      code: 'CHAT_MODERATION_UNAVAILABLE',
      statusCode: 503,
    });
    expect(await restarted.run(askRequest, validIntent)).toEqual({ ok: false, reason: 'budget' });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(await advanceMatch(database, match.publicId)).toMatchObject({
      status: 'committed',
      ball: { seq: 1 },
    });

    proxy.restore();
    await until(() => restartedClient.status === 'ready' || undefined);
    expect(await restarted.admission.reserve('commentary', 500)).toBeUndefined();
    expect(await restarted.run(askRequest, validIntent)).toEqual({
      ok: true,
      value: { intent: 'score' },
    });
    expect(await restarted.run(askRequest, validIntent)).toEqual({ ok: false, reason: 'budget' });
    expect(transport).toHaveBeenCalledTimes(2);
  } finally {
    await Promise.all([firstClient, restartedClient].map(closeRedisConnection));
    await proxy.close();
    await match.remove();
    await close();
  }
});

test('drains commentary and summary jobs once under quota exhaustion across worker restarts', async () => {
  const { first, prefix, close } = quota();
  const match = await createTestMatch(database);
  const transport = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 429, headers: { 'Retry-After': '120' } }),
  );
  const provider = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' }, transport)!;
  const run = createAIRunner(
    guardFreeGroqProvider(provider, first, logger, async () => {}),
    logger,
    3_000,
    1,
    async () => true,
  );
  const startWorker = () =>
    startIntelligenceWorker({
      database,
      redis,
      prefix,
      logger,
      run,
      concurrency: 1,
      includeFallbacks: false,
      freeMode: true,
      batchSize: 6,
      batchWaitMs: 0,
    });
  const where = { matchId: match.id };
  const deliver = (now: Date) =>
    advanceMatch(database, match.publicId, {
      now: () => now,
      intervalMs: 2_750,
      generate: ({ inningsNumber, state }) => ({
        kind: inningsNumber === 1 ? 'legal' : 'wide',
        source: 'bat',
        boundary: 0,
        runningRuns: 0,
        dismissal:
          inningsNumber === 1
            ? { kind: 'bowled', batterId: state.strikerId!, fielderId: null }
            : null,
      }),
    });
  const workers: ReturnType<typeof startIntelligenceWorker>[] = [];
  try {
    const start = Date.now();
    for (let index = 0; index < 24; index++)
      expect(await deliver(new Date(start + index * 2_750))).toMatchObject({ status: 'committed' });
    expect(await database.intelligenceJob.count({ where: { ...where, kind: 'commentary' } })).toBe(
      24,
    );
    expect(
      await database.intelligenceJob.count({ where: { ...where, kind: 'innings_summary' } }),
    ).toBe(4);
    const drain = () =>
      until(
        async () =>
          (await database.intelligenceJob.count({ where: { ...where, completedAt: null } })) ===
            0 || undefined,
      );
    const worker = startWorker();
    workers.push(worker);
    await drain();
    await worker.close();

    expect(await deliver(new Date(start + 24 * 2_750))).toMatchObject({
      status: 'committed',
      ball: { seq: 25 },
    });
    workers.push(startWorker());
    await drain();
    expect(
      await database.intelligenceJob.count({
        where: { ...where, attempts: 1, leaseToken: null, completedAt: { not: null } },
      }),
    ).toBe(29);
    const results = await database.intelligenceUpdate.findMany({ where, select: { event: true } });
    expect(results).toHaveLength(29);
    for (const { event } of results) expect(event).toMatchObject({ source: 'fallback' });
    expect(transport).toHaveBeenCalledTimes(1);
  } finally {
    await Promise.all(workers.map(({ close: stop }) => stop()));
    await match.remove();
    await close();
  }
});
