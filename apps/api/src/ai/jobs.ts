import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ballEventSchema, intelligenceFrameSchema, type IntelligenceFrame } from '@krikbuzz/shared';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { Prisma } from '../generated/prisma/client.js';
import type { Database } from '../platform/database.js';
import { scoreChannel } from '../realtime/channels.js';
import { planCommentary, planSummary } from './editorial.js';
import type { AIFailure, AIRunner } from './runtime.js';

type Job = {
  matchId: string;
  seq: bigint;
  kind: 'commentary' | 'innings_summary';
  inningsId: string;
  attempts: number;
  token: string;
};
type WithoutRevision<T> = T extends IntelligenceFrame ? Omit<T, 'revision'> : never;

export async function claimIntelligenceJob(database: Database, includeFallbacks = true) {
  const token = randomUUID();
  const [job] = await database.$queryRaw<Omit<Job, 'token'>[]>`
    WITH due AS (
      SELECT match_id, seq, kind FROM intelligence_jobs
      WHERE completed_at IS NULL AND available_at <= statement_timestamp()
        ${includeFallbacks ? Prisma.empty : Prisma.sql`AND result IS NULL`}
        AND (lease_until IS NULL OR lease_until <= statement_timestamp())
      ORDER BY available_at, match_id, seq, kind
      LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE intelligence_jobs AS jobs
    SET lease_token = ${token}::uuid, lease_until = clock_timestamp() + interval '30 seconds',
        attempts = jobs.attempts + 1
    FROM due WHERE (jobs.match_id, jobs.seq, jobs.kind) = (due.match_id, due.seq, due.kind)
    RETURNING jobs.match_id AS "matchId", jobs.seq, jobs.kind, jobs.innings_id AS "inningsId", jobs.attempts
  `;
  return job ? { ...job, token } : undefined;
}

function retrySeconds(attempts: number, reason: AIFailure | undefined) {
  if (reason === 'unconfigured') return 60;
  if (reason === 'rate_limit') return 60 + Math.floor(Math.random() * 15);
  if (reason === 'budget' || reason === 'busy') return 20 + Math.floor(Math.random() * 10);
  return Math.min(900, 10 * 2 ** Math.min(7, attempts - 1));
}

export async function finishIntelligenceJob(
  database: Database,
  job: Job,
  update: WithoutRevision<IntelligenceFrame>,
  reason?: AIFailure,
) {
  return database.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ hasResult: boolean }[]>`
      SELECT result IS NOT NULL AS "hasResult" FROM intelligence_jobs
      WHERE match_id = ${job.matchId}::uuid AND seq = ${job.seq} AND kind = ${job.kind}
        AND completed_at IS NULL AND lease_token = ${job.token}::uuid AND lease_until > clock_timestamp()
      FOR UPDATE
    `;
    if (!row) return;
    const key = { matchId_seq_kind: { matchId: job.matchId, seq: job.seq, kind: job.kind } };
    if (update.source === 'fallback' && row.hasResult) {
      await tx.$executeRaw`
        UPDATE intelligence_jobs SET lease_token = NULL, lease_until = NULL,
          available_at = clock_timestamp() + ${retrySeconds(job.attempts, reason)} * interval '1 second'
        WHERE match_id = ${job.matchId}::uuid AND seq = ${job.seq} AND kind = ${job.kind}
      `;
      return;
    }
    const [head] = await tx.$queryRaw<{ revision: bigint }[]>`
      INSERT INTO intelligence_streams (match_id, revision) VALUES (${job.matchId}::uuid, 1)
      ON CONFLICT (match_id) DO UPDATE SET revision = intelligence_streams.revision + 1
      RETURNING revision
    `;
    if (!head) throw new Error('Unable to allocate an intelligence revision.');
    const event = intelligenceFrameSchema.parse({ ...update, revision: Number(head.revision) });
    const generated = event.source === 'generated';
    await tx.intelligenceJob.update({
      where: key,
      data: {
        result: event,
        leaseToken: null,
        leaseUntil: null,
        ...(generated
          ? { completedAt: new Date() }
          : { availableAt: new Date(Date.now() + retrySeconds(job.attempts, reason) * 1000) }),
      },
    });
    await tx.intelligenceUpdate.create({
      data: { matchId: job.matchId, revision: head.revision, event },
    });
    return event;
  });
}

export async function processIntelligenceJob(database: Database, job: Job, run: AIRunner) {
  const delivery = await database.delivery.findUniqueOrThrow({
    where: { matchId_seq: { matchId: job.matchId, seq: job.seq } },
    select: { event: true },
  });
  const ball = ballEventSchema.parse(delivery.event);
  if (BigInt(ball.seq) !== job.seq || ball.inningsId !== job.inningsId)
    throw new Error('Intelligence job source does not match its delivery.');
  const identity = {
    matchId: ball.matchId,
    seq: ball.seq,
    cycleId: ball.cycleId,
    inningsId: ball.inningsId,
  };
  if (job.kind === 'commentary') {
    const plan = await planCommentary(ball, run);
    return finishIntelligenceJob(
      database,
      job,
      { ...identity, type: 'commentary', source: plan.source, text: plan.text },
      'reason' in plan ? plan.reason : undefined,
    );
  }
  const plan = await planSummary(ball, run);
  return finishIntelligenceJob(
    database,
    job,
    {
      ...identity,
      type: 'innings_summary',
      innings: ball.innings.number,
      source: plan.source,
      highlights: plan.highlights,
    },
    'reason' in plan ? plan.reason : undefined,
  );
}

async function recordBacklog(database: Database, logger: Logger) {
  const [row] = await database.$queryRaw<
    { pending: number; ready: number; oldestDueAt: Date | null }[]
  >`
    SELECT count(*)::int AS pending,
      count(*) FILTER (WHERE available_at <= clock_timestamp())::int AS ready,
      min(available_at) FILTER (WHERE available_at <= clock_timestamp()) AS "oldestDueAt"
    FROM (SELECT available_at FROM intelligence_jobs WHERE completed_at IS NULL ORDER BY available_at LIMIT 10001) AS backlog
  `;
  logger.info(row ?? {}, 'Intelligence job backlog (counts capped at 10001)');
}

export function startIntelligenceWorker(options: {
  database: Database;
  redis: Redis;
  prefix: string;
  logger: Logger;
  concurrency: number;
  run: AIRunner;
  includeFallbacks: boolean;
}) {
  const { database, redis, prefix, logger, concurrency, run } = options;
  const stopping = new AbortController();
  const pause = (ms: number) =>
    sleep(ms, undefined, { signal: stopping.signal }).catch(() => undefined);
  async function consume() {
    while (!stopping.signal.aborted) {
      try {
        const job = await claimIntelligenceJob(database, options.includeFallbacks);
        if (!job) {
          await pause(400);
          continue;
        }
        const update = await processIntelligenceJob(database, job, run);
        if (update && redis.status === 'ready')
          void redis
            .publish(
              scoreChannel(prefix, job.matchId),
              JSON.stringify({
                version: 1,
                intelligenceRevision: update.revision,
              }),
            )
            .catch(() => logger.warn('Intelligence notice will be recovered from PostgreSQL'));
      } catch {
        logger.warn('Intelligence job will retry after lease expiry or database recovery');
        await pause(1_000);
      }
    }
  }
  async function monitor() {
    while (!stopping.signal.aborted) {
      try {
        await recordBacklog(database, logger);
      } catch {
        logger.warn('Intelligence backlog sampling unavailable');
      }
      await pause(30_000);
    }
  }
  const tasks = [...Array.from({ length: concurrency }, consume), monitor()];
  return {
    async close() {
      stopping.abort();
      await Promise.all(tasks);
    },
  };
}
