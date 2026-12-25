import { Queue, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { z } from 'zod';

export const foundationQueueName = 'foundation';
export const probeJobName = 'health-probe';

const probeSchema = z.strictObject({ correlationId: z.uuid() });
type ProbeJob = z.infer<typeof probeSchema>;
type ProbeResult = ProbeJob & { status: 'ok' };

export function createFoundationQueue(connection: Redis, prefix: string) {
  return new Queue<ProbeJob, ProbeResult, typeof probeJobName>(foundationQueueName, {
    connection,
    prefix,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 500 },
      removeOnComplete: { age: 3_600, count: 100 },
      removeOnFail: { age: 86_400, count: 100 },
    },
  });
}

export function createFoundationWorker(
  connection: Redis,
  prefix: string,
  concurrency: number,
  logger: Logger,
) {
  const worker = new Worker<ProbeJob, ProbeResult, typeof probeJobName>(
    foundationQueueName,
    async (job) => {
      if (job.name !== probeJobName) throw new Error('Unsupported foundation job');
      return { ...probeSchema.parse(job.data), status: 'ok' };
    },
    { connection, prefix, concurrency },
  );
  worker.on('ready', () => logger.info('Foundation worker ready'));
  worker.on('error', () => logger.error('Foundation worker error'));
  worker.on('failed', (job) => logger.warn({ jobId: job?.id }, 'Foundation job failed'));
  return worker;
}
