import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createDatabase } from './platform/database.js';
import { readEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { createReadinessCheck } from './platform/readiness.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';

function start(): void {
  const env = readEnvironment();
  const logger = createLogger('krikbuzz-api', env.LOG_LEVEL);
  const db = createDatabase(env.DATABASE_URL);
  const redis = createRedisConnection(env.REDIS_URL, 'api', logger);
  let shuttingDown = false;

  const app = createApp({
    logger,
    corsOrigins: env.CORS_ORIGINS,
    checkReadiness: createReadinessCheck(
      () => db.$queryRaw`SELECT 1`,
      () => redis.ping(),
    ),
    isShuttingDown: () => shuttingDown,
  });
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, app);

  async function closeDependencies(): Promise<void> {
    const results = await Promise.allSettled([db.$disconnect(), closeRedisConnection(redis)]);
    if (results.some((result) => result.status === 'rejected')) {
      throw new Error('A dependency did not shut down cleanly');
    }
  }

  installShutdown(logger, async () => {
    shuttingDown = true;
    try {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    } finally {
      await closeDependencies();
    }
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    logger.error({ code: error.code }, 'Could not listen for HTTP requests');
    process.exitCode = 1;
    void closeDependencies().catch(() => logger.error('Could not close API dependencies'));
  });
  server.listen(env.PORT, env.HOST, () => logger.info({ port: env.PORT }, 'API listening'));
}

try {
  start();
} catch (error) {
  const message =
    error instanceof Error && error.message.startsWith('Invalid or missing environment variables:')
      ? error.message
      : 'API startup failed';
  createLogger('krikbuzz-api').fatal(message);
  process.exitCode = 1;
}
