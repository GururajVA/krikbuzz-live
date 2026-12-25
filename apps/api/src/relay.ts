import { setTimeout as sleep } from 'node:timers/promises';
import { createDatabase } from './platform/database.js';
import { readRelayEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';
import { settleNextPredictionWindow } from './predictions/settlement.js';
import { scoreChannel } from './realtime/channels.js';
import { publishPending } from './realtime/publication.js';

async function start() {
  const env = readRelayEnvironment();
  const logger = createLogger('krikbuzz-relay', env.LOG_LEVEL);
  const database = createDatabase(env.DATABASE_URL);
  const redis = createRedisConnection(env.REDIS_URL, 'relay', logger);
  void redis.connect().catch(() => undefined);
  const stop = new AbortController();

  async function run(work: () => Promise<boolean>, interval: number, failure: string) {
    while (!stop.signal.aborted) {
      let delay = interval;
      try {
        if (await work()) continue;
      } catch {
        delay = 250;
        logger.warn(failure);
      }
      await sleep(delay, undefined, { signal: stop.signal }).catch((error: unknown) => {
        if (!stop.signal.aborted) throw error;
      });
    }
  }

  logger.info('Outbox relay started');
  const running = Promise.all([
    run(
      async () => (await publishPending(database, redis, env.REALTIME_CHANNEL_PREFIX)) === 64,
      50,
      'Outbox publication deferred.',
    ),
    run(
      async () => {
        const result = await settleNextPredictionWindow(database);
        if (result?.update && redis.status === 'ready') {
          await redis
            .publish(
              scoreChannel(env.REALTIME_CHANNEL_PREFIX, result.update.matchId),
              JSON.stringify({
                version: 1,
                predictionRevision: result.update.revision,
              }),
            )
            .catch(() => logger.warn('Prediction notification will be recovered from PostgreSQL.'));
        }
        return result !== null;
      },
      150,
      'Prediction settlement deferred.',
    ),
  ]);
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
