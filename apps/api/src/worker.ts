import { reserveAIRequest } from './ai/admission.js';
import { startIntelligenceWorker } from './ai/jobs.js';
import { createAIProvider } from './ai/provider.js';
import { createAIRunner } from './ai/runtime.js';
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
  const run = createAIRunner(
    provider,
    logger,
    env.AI_TIMEOUT_MS,
    env.AI_JOB_CONCURRENCY,
    async () =>
      (
        await reserveAIRequest(
          aiRedis,
          `${env.REALTIME_CHANNEL_PREFIX}:ai:background`,
          env.AI_JOB_REQUESTS_PER_MINUTE,
        )
      ).allowed,
  );
  const intelligence = startIntelligenceWorker({
    database,
    redis: aiRedis,
    prefix: env.REALTIME_CHANNEL_PREFIX,
    logger,
    concurrency: env.AI_JOB_CONCURRENCY,
    includeFallbacks: provider !== undefined,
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
