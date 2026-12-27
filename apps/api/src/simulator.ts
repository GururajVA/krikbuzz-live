import { setTimeout as sleep } from 'node:timers/promises';
import { DEMO_MATCH_PUBLIC_ID } from '@krikbuzz/shared';
import { advanceMatch } from './matches/simulation.js';
import { createDatabase } from './platform/database.js';
import { readSimulatorEnvironment } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { installShutdown } from './platform/shutdown.js';

async function start(): Promise<void> {
  const env = readSimulatorEnvironment();
  const logger = createLogger('krikbuzz-simulator', env.LOG_LEVEL);
  const database = createDatabase(env.DATABASE_URL);
  const stop = new AbortController();

  async function run() {
    while (!stop.signal.aborted) {
      let waitMs = 150;
      try {
        const result = await advanceMatch(database, DEMO_MATCH_PUBLIC_ID, {
          intervalMs: env.SIMULATION_INTERVAL_MS,
        });
        if (result.status === 'committed') {
          logger.debug(
            { seq: result.ball.seq, cycleId: result.ball.cycleId },
            'Delivery committed',
          );
        }
        if (result.status !== 'missing' && result.nextDeliveryAt) {
          waitMs = Math.max(100, Math.min(1_000, result.nextDeliveryAt.getTime() - Date.now()));
        }
      } catch {
        waitMs = 1_000;
        logger.error('Simulation tick failed. Retrying from the stored match position.');
      }
      await sleep(waitMs, undefined, { signal: stop.signal }).catch((error: unknown) => {
        if (!stop.signal.aborted) throw error;
      });
    }
  }

  logger.info('Simulator started');
  const running = run();
  installShutdown(logger, async () => {
    stop.abort();
    await running;
    await database.$disconnect();
  });
  await running;
}

void start().catch((error: unknown) => {
  const message =
    error instanceof Error && error.message.startsWith('Invalid or missing environment variables:')
      ? error.message
      : 'Simulator startup failed';
  createLogger('krikbuzz-simulator').fatal(message);
  process.exitCode = 1;
});
