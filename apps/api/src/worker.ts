import { readWorkerEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { createFoundationWorker } from './platform/queue.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';

function start(): void {
  const env = readWorkerEnvironment();
  const logger = createLogger('krikbuzz-worker', env.LOG_LEVEL);
  const redis = createRedisConnection(env.REDIS_URL, 'worker', logger);
  const worker = createFoundationWorker(redis, env.QUEUE_PREFIX, env.WORKER_CONCURRENCY, logger);

  installShutdown(logger, async () => {
    try {
      await worker.close();
    } finally {
      await closeRedisConnection(redis);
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
