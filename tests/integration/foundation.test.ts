import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect, test, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createDatabase } from '../../apps/api/src/platform/database.js';
import { createLogger } from '../../apps/api/src/platform/logger.js';
import {
  createFoundationQueue,
  createFoundationWorker,
  probeJobName,
} from '../../apps/api/src/platform/queue.js';
import { createReadinessCheck } from '../../apps/api/src/platform/readiness.js';
import { closeRedisConnection, createRedisConnection } from '../../apps/api/src/platform/redis.js';

const logger = createLogger('integration-test', 'silent');

function testUrl(name: 'TEST_DATABASE_URL' | 'TEST_REDIS_URL'): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the foundation integration suite`);
  return value;
}

test('readiness checks real PostgreSQL and Redis connections', async () => {
  const database = createDatabase(testUrl('TEST_DATABASE_URL'));
  const redis = createRedisConnection(testUrl('TEST_REDIS_URL'), 'api', logger);
  try {
    const app = createApp({
      logger,
      corsOrigins: [],
      checkReadiness: createReadinessCheck(
        () => database.$queryRaw`SELECT 1`,
        () => redis.ping(),
      ),
    });
    await request(app)
      .get('/api/readiness')
      .expect(200, {
        status: 'ready',
        dependencies: { postgres: 'ok', redis: 'ok' },
      });
  } finally {
    await Promise.all([database.$disconnect(), closeRedisConnection(redis)]);
  }
});

test('a BullMQ worker consumes a real Redis-backed foundation job', async () => {
  const url = testUrl('TEST_REDIS_URL');
  const prefix = `krikbuzz-test-${randomUUID()}`;
  const correlationId = randomUUID();
  const producerConnection = createRedisConnection(url, 'producer', logger);
  const workerConnection = createRedisConnection(url, 'worker', logger);
  const queue = createFoundationQueue(producerConnection, prefix);
  const worker = createFoundationWorker(workerConnection, prefix, 1, logger);

  try {
    await Promise.all([queue.waitUntilReady(), worker.waitUntilReady()]);
    const job = await queue.add(probeJobName, { correlationId }, { jobId: correlationId });
    expect(job.id).toBe(correlationId);

    await vi.waitFor(
      async () => {
        const completed = await queue.getJob(correlationId);
        expect(completed?.returnvalue).toEqual({ status: 'ok', correlationId });
      },
      { timeout: 8_000, interval: 100 },
    );
  } finally {
    try {
      await worker.close();
      await queue.obliterate();
    } finally {
      await queue.close();
      await Promise.all([
        closeRedisConnection(producerConnection),
        closeRedisConnection(workerConnection),
      ]);
    }
  }
});
