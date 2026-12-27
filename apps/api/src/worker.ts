import {
  createFreeGroqAdmission,
  holdEditorialRequests,
  reserveEditorialRequest,
} from './ai/admission.js';
import { startIntelligenceWorker } from './ai/jobs.js';
import { createAIProvider } from './ai/provider.js';
import { createAIRunner } from './ai/runtime.js';
import { recordEditorialUsage } from './ai/usage.js';
import { createDatabase } from './platform/database.js';
import { readWorkerEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { createFoundationWorker } from './platform/queue.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';
import { readPushConfiguration } from './push/config.js';
import { startPushWorker } from './push/worker.js';

function start(): void {
  const env = readWorkerEnvironment();
  const logger = createLogger('krikbuzz-worker', env.LOG_LEVEL);
  const redis = createRedisConnection(env.REDIS_URL, 'worker', logger);
  const aiRedis = createRedisConnection(env.REDIS_URL, 'producer', logger);
  const database = createDatabase(env.DATABASE_URL);
  const provider = createAIProvider(env);
  const fallback =
    env.AI_FALLBACK_PROVIDER !== env.AI_PROVIDER
      ? createAIProvider({ ...env, AI_PROVIDER: env.AI_FALLBACK_PROVIDER })
      : undefined;
  const freeGroq = env.AI_GROQ_FREE_MODE
    ? createFreeGroqAdmission(aiRedis, env.REALTIME_CHANNEL_PREFIX)
    : undefined;
  const budgetKey = (name: string) => `${env.REALTIME_CHANNEL_PREFIX}:ai:background:${name}`;
  const run = createAIRunner(
    provider,
    logger,
    env.AI_TIMEOUT_MS,
    env.AI_JOB_CONCURRENCY,
    freeGroq
      ? () => freeGroq.reserve('editorial')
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
        const gemini = attempt.provider.name === 'gemini';
        await Promise.all([
          recordEditorialUsage(
            database,
            attempt,
            gemini ? env.AI_GEMINI_INPUT_USD_PER_MILLION : env.AI_GROQ_INPUT_USD_PER_MILLION,
            gemini ? env.AI_GEMINI_OUTPUT_USD_PER_MILLION : env.AI_GROQ_OUTPUT_USD_PER_MILLION,
          ),
          attempt.reason === 'rate_limit'
            ? freeGroq
              ? freeGroq.cooldown(attempt.retryAfterSeconds ?? 60)
              : holdEditorialRequests(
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
    includeFallbacks: !freeGroq && Boolean(provider || fallback),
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
