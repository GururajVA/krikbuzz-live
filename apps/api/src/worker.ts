import { holdEditorialRequests, reserveEditorialRequest } from './ai/admission.js';
import { createFreeGroqAdmission, guardFreeGroqProvider } from './ai/free-groq.js';
import { startIntelligenceWorker } from './ai/jobs.js';
import { createAIProvider } from './ai/provider.js';
import { createAIRunner } from './ai/runtime.js';
import { recordEditorialUsage } from './ai/usage.js';
import { createDatabase } from './platform/database.js';
import { readFreeGroqBudget, readWorkerEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { createFoundationWorker } from './platform/queue.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';
import { readPushConfiguration } from './push/config.js';
import { startPushWorker } from './push/worker.js';

function start(): void {
  const env = readWorkerEnvironment();
  const budget = env.AI_GROQ_FREE_MODE ? readFreeGroqBudget() : undefined;
  const logger = createLogger('krikbuzz-worker', env.LOG_LEVEL);
  const redis = createRedisConnection(env.REDIS_URL, 'worker', logger);
  const aiRedis = createRedisConnection(env.REDIS_URL, 'producer', logger);
  const database = createDatabase(env.DATABASE_URL);
  const configuredModel = createAIProvider(env);
  const quota =
    budget && configuredModel ? createRedisConnection(env.REDIS_URL, 'quota', logger) : undefined;
  const provider =
    quota && configuredModel
      ? guardFreeGroqProvider(
          configuredModel,
          createFreeGroqAdmission(quota, env.REALTIME_CHANNEL_PREFIX, budget),
          logger,
          (attempt) => recordEditorialUsage(database, attempt, undefined, undefined),
        )
      : configuredModel;
  void quota?.connect().catch(() => undefined);
  const fallback =
    env.AI_FALLBACK_PROVIDER !== env.AI_PROVIDER
      ? createAIProvider({ ...env, AI_PROVIDER: env.AI_FALLBACK_PROVIDER })
      : undefined;
  const budgetKey = (name: string) => `${env.REALTIME_CHANNEL_PREFIX}:ai:background:${name}`;
  const run = createAIRunner(
    provider,
    logger,
    env.AI_TIMEOUT_MS,
    env.AI_JOB_CONCURRENCY,
    quota
      ? async () => true
      : (candidate) =>
          reserveEditorialRequest(
            aiRedis,
            budgetKey(candidate.name),
            candidate === fallback
              ? env.AI_FALLBACK_REQUESTS_PER_MINUTE
              : env.AI_JOB_REQUESTS_PER_MINUTE,
            candidate === fallback ? env.AI_FALLBACK_REQUESTS_PER_DAY : env.AI_JOB_REQUESTS_PER_DAY,
          ),
    {
      ...(fallback ? { fallback } : {}),
      async onAttempt(attempt) {
        if (quota) return; // The Free transport meters actual dispatches, including chat and Ask.
        const gemini = attempt.provider.name === 'gemini';
        await Promise.all([
          recordEditorialUsage(
            database,
            attempt,
            gemini ? env.AI_GEMINI_INPUT_USD_PER_MILLION : env.AI_GROQ_INPUT_USD_PER_MILLION,
            gemini ? env.AI_GEMINI_OUTPUT_USD_PER_MILLION : env.AI_GROQ_OUTPUT_USD_PER_MILLION,
          ),
          attempt.reason === 'rate_limit'
            ? holdEditorialRequests(
                aiRedis,
                budgetKey(attempt.provider.name),
                attempt.retryAfterSeconds ?? 60,
              )
            : undefined,
        ]);
      },
    },
  );
  const intelligence = startIntelligenceWorker({
    database,
    redis: aiRedis,
    prefix: env.REALTIME_CHANNEL_PREFIX,
    logger,
    concurrency: env.AI_JOB_CONCURRENCY,
    includeFallbacks: !env.AI_GROQ_FREE_MODE && Boolean(provider || fallback),
    freeMode: env.AI_GROQ_FREE_MODE,
    batchSize: env.AI_COMMENTARY_BATCH_SIZE,
    batchWaitMs: provider || fallback ? env.AI_COMMENTARY_BATCH_WAIT_MS : 0,
    run,
  });
  const worker = createFoundationWorker(redis, env.QUEUE_PREFIX, env.WORKER_CONCURRENCY, logger);
  const push = startPushWorker(database, readPushConfiguration(logger), logger);

  installShutdown(logger, async () => {
    try {
      await Promise.all([worker.close(), intelligence.close(), push.close()]);
    } finally {
      await Promise.all([
        closeRedisConnection(redis),
        closeRedisConnection(aiRedis),
        quota && closeRedisConnection(quota),
        database.$disconnect(),
      ]);
    }
  });
}

try {
  start();
} catch (error) {
  const message =
    error instanceof Error && error.message.startsWith('Invalid or missing environment variables:')
      ? error.message
      : 'Worker startup failed';
  createLogger('krikbuzz-worker').fatal(message);
  process.exitCode = 1;
}
