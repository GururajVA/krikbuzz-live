import { setTimeout as sleep } from 'node:timers/promises';
import { createDatabase } from './platform/database.js';
import { readRelayEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';
import { publishPending } from './realtime/publication.js';

async function start() {
  const env = readRelayEnvironment();
  const logger = createLogger('krikbuzz-relay', env.LOG_LEVEL);
  const database = createDatabase(env.DATABASE_URL);
  const redis = createRedisConnection(env.REDIS_URL, 'relay', logger);
  void redis.connect().catch(() => undefined);
  const stop = new AbortController();

  async function run() {
    while (!stop.signal.aborted) {
      let delay = 50;
      try {
        if ((await publishPending(database, redis, env.REALTIME_CHANNEL_PREFIX)) === 64) continue;
      } catch {
        delay = 250;
        logger.warn('Outbox publication deferred.');
      }
      await sleep(delay, undefined, { signal: stop.signal }).catch((error: unknown) => {
        if (!stop.signal.aborted) throw error;
      });
    }
  }

  logger.info('Outbox relay started');
  const running = run();
  installShutdown(logger, async () => {
    stop.abort();
    try {
      await running;
    } finally {
      await Promise.all([closeRedisConnection(redis), database.$disconnect()]);
    }
  });
  await running;
}

void start().catch((error: unknown) => {
  createLogger('krikbuzz-relay').fatal(
    error instanceof Error && error.message.startsWith('Invalid or missing environment variables:')
      ? error.message
      : 'Outbox relay startup failed',
  );
  process.exitCode = 1;
});
