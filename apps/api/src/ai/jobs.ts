import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ballEventSchema, intelligenceFrameSchema, type IntelligenceFrame } from '@krikbuzz/shared';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { Prisma } from '../generated/prisma/client.js';
import type { Database } from '../platform/database.js';
import { scoreChannel } from '../realtime/channels.js';
import { planCommentary, planCommentaryBatch, planSummary } from './editorial.js';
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

export async function claimIntelligenceJob(
  database: Database,
  includeFallbacks = true,
  kind?: Job['kind'],
) {
  const token = randomUUID();
  const [job] = await database.$queryRaw<Omit<Job, 'token'>[]>`
    WITH due AS (
      SELECT match_id, seq, kind FROM intelligence_jobs
      WHERE completed_at IS NULL AND available_at <= statement_timestamp()
        ${includeFallbacks ? Prisma.empty : Prisma.sql`AND result IS NULL`}
        ${kind ? Prisma.sql`AND kind = ${kind}` : Prisma.empty}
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

export async function claimCommentaryBatch(
  database: Pick<Database, '$queryRaw'>,
  size: number,
  waitMs: number,
  includeFallbacks: boolean,
  onlyMatchId?: string,
) {
  const token = randomUUID();
  const eligibility = Prisma.sql`completed_at IS NULL AND kind = 'commentary'
    AND available_at <= statement_timestamp()
    AND (lease_until IS NULL OR lease_until <= statement_timestamp())
    ${onlyMatchId ? Prisma.sql`AND match_id = ${onlyMatchId}::uuid` : Prisma.empty}
    ${includeFallbacks ? Prisma.empty : Prisma.sql`AND result IS NULL`}`;
  // Serialize each match's claim until the lease write commits. Without this gate,
  // competing SKIP LOCKED scans can each take too few rows to qualify as a full batch.
  const jobs = await database.$queryRaw<Omit<Job, 'token'>[]>`
    WITH candidates AS MATERIALIZED (
      SELECT match_id, available_at FROM intelligence_jobs WHERE ${eligibility}
      ORDER BY available_at, match_id, seq LIMIT 96
    ), seed AS (
      SELECT match_id FROM candidates GROUP BY match_id
      HAVING count(*) >= ${size} OR
        min(available_at) <= statement_timestamp() - ${waitMs} * interval '1 millisecond'
      ORDER BY min(available_at), match_id LIMIT 1
    ), locked_match AS MATERIALIZED (
      SELECT match_id FROM seed
      WHERE pg_try_advisory_xact_lock(hashtextextended('krikbuzz:commentary-batch:' || match_id::text, 0))
    ), due AS MATERIALIZED (
      SELECT match_id, seq, available_at FROM intelligence_jobs
      WHERE ${eligibility} AND match_id = (SELECT match_id FROM locked_match)
      ORDER BY available_at, seq LIMIT ${size} FOR UPDATE SKIP LOCKED
    ), ready AS (
      SELECT count(*) >= ${size} OR
        min(available_at) <= statement_timestamp() - ${waitMs} * interval '1 millisecond' AS ready
      FROM due
    )
    UPDATE intelligence_jobs AS jobs
    SET lease_token = ${token}::uuid, lease_until = clock_timestamp() + interval '60 seconds',
        attempts = jobs.attempts + 1
    FROM due, ready
    WHERE ready.ready AND (jobs.match_id, jobs.seq) = (due.match_id, due.seq) AND jobs.kind = 'commentary'
    RETURNING jobs.match_id AS "matchId", jobs.seq, jobs.kind, jobs.innings_id AS "inningsId", jobs.attempts
  `;
  return jobs.map((job) => ({ ...job, token }));
}

function retrySeconds(attempts: number, reason: AIFailure | undefined) {
  if (reason === 'unconfigured') return 60;
  if (reason === 'rate_limit') return 60 + Math.floor(Math.random() * 15);
  if (reason === 'budget' || reason === 'busy') return 20 + Math.floor(Math.random() * 10);
  return Math.min(900, 10 * 2 ** Math.min(7, attempts - 1) + Math.floor(Math.random() * 10));
}

export async function finishIntelligenceJob(
  database: Database,
  job: Job,
  update: WithoutRevision<IntelligenceFrame>,
  reason?: AIFailure,
  archiveFallback = false,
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
    await tx.intelligenceJob.update({
      where: key,
      data: {
        result: event,
        leaseToken: null,
        leaseUntil: null,
        ...(event.source === 'generated' || archiveFallback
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

async function loadSource(database: Database, job: Job) {
  const delivery = await database.delivery.findUniqueOrThrow({
    where: { matchId_seq: { matchId: job.matchId, seq: job.seq } },
    select: { event: true },
  });
  const ball = ballEventSchema.parse(delivery.event);
  if (BigInt(ball.seq) !== job.seq || ball.inningsId !== job.inningsId)
    throw new Error('Intelligence job source does not match its delivery.');
  return ball;
}

function sourceIdentity(ball: Awaited<ReturnType<typeof loadSource>>) {
  return {
    matchId: ball.matchId,
    seq: ball.seq,
    cycleId: ball.cycleId,
    inningsId: ball.inningsId,
  };
}

const factualOnly: AIRunner = async () => ({ ok: false, reason: 'budget' });
const commentaryFreshMs = 2 * 60_000;
const summaryFreshMs = 15 * 60_000;

export async function processIntelligenceJob(
  database: Database,
  job: Job,
  run: AIRunner,
  freeMode = false,
) {
  const ball = await loadSource(database, job);
  const identity = sourceIdentity(ball);
  const freshMs = job.kind === 'commentary' ? commentaryFreshMs : summaryFreshMs;
  const planner =
    freeMode && Date.now() - Date.parse(ball.occurredAt) > freshMs ? factualOnly : run;
  if (job.kind === 'commentary') {
    const plan = await planCommentary(ball, planner);
    return finishIntelligenceJob(
      database,
      job,
      { ...identity, type: 'commentary', source: plan.source, text: plan.text },
      'reason' in plan ? plan.reason : undefined,
      freeMode,
    );
  }
  const plan = await planSummary(ball, planner);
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
    freeMode,
  );
}

export async function processCommentaryBatch(
  database: Database,
  jobs: readonly Job[],
  run: AIRunner,
  freeMode = false,
) {
  const matchId = jobs[0]?.matchId;
  if (!matchId) return [];
  if (jobs.some((job) => job.matchId !== matchId || job.kind !== 'commentary'))
    throw new Error('A commentary batch must contain only commentary jobs from one match.');
  const deliveries = await database.delivery.findMany({
    where: { matchId, seq: { in: jobs.map(({ seq }) => seq) } },
    select: { seq: true, event: true },
  });
  const bySequence = new Map(
    deliveries.map(({ seq, event }) => [seq, ballEventSchema.parse(event)]),
  );
  const balls = jobs.map((job) => {
    const ball = bySequence.get(job.seq);
    if (!ball || BigInt(ball.seq) !== job.seq || ball.inningsId !== job.inningsId)
      throw new Error('Commentary job source does not match its delivery.');
    return ball;
  });
  // A recovered queue keeps every delivery and factual line. Spend Free quota
  // on live batches, and complete fallback jobs after one pass.
  const cutoff = Date.now() - commentaryFreshMs;
  const planner =
    freeMode && balls.some(({ occurredAt }) => Date.parse(occurredAt) < cutoff) ? factualOnly : run;
  const plans = await planCommentaryBatch(balls, planner);
  const updates = [];
  for (const [index, ball] of balls.entries()) {
    const plan = plans[index]!;
    updates.push(
      await finishIntelligenceJob(
        database,
        jobs[index]!,
        {
          ...sourceIdentity(ball),
          type: 'commentary',
          source: plan.source,
          text: plan.text,
        },
        plan.source === 'fallback' ? plan.reason : undefined,
        freeMode,
      ),
    );
  }
  return updates;
}

async function recordBacklog(database: Database, logger: Logger, includeFallbacks: boolean) {
  const [row] = await database.$queryRaw<
    { pending: number; ready: number; provisional: number; oldestDueAt: Date | null }[]
  >`
    SELECT count(*)::int AS pending,
      count(*) FILTER (WHERE available_at <= clock_timestamp())::int AS ready,
      count(*) FILTER (WHERE result IS NOT NULL)::int AS provisional,
      min(available_at) FILTER (WHERE available_at <= clock_timestamp()) AS "oldestDueAt"
    FROM (
      SELECT available_at, result FROM intelligence_jobs WHERE completed_at IS NULL
      ${includeFallbacks ? Prisma.empty : Prisma.sql`AND result IS NULL`}
      ORDER BY available_at LIMIT 10001
    ) AS backlog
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
  freeMode?: boolean;
  batchSize?: number;
  batchWaitMs?: number;
}) {
  const { database, redis, prefix, logger, concurrency, run } = options;
  const stopping = new AbortController();
  const pause = (ms: number) =>
    sleep(ms, undefined, { signal: stopping.signal }).catch(() => undefined);
  async function consume() {
    while (!stopping.signal.aborted) {
      try {
        const summary = await claimIntelligenceJob(
          database,
          options.includeFallbacks,
          'innings_summary',
        );
        const jobs = summary
          ? []
          : await claimCommentaryBatch(
              database,
              options.batchSize ?? 6,
              options.batchWaitMs ?? (options.includeFallbacks ? 12_000 : 0),
              options.includeFallbacks,
            );
        if (!summary && !jobs.length) {
          await pause(400);
          continue;
        }
        const updates = summary
          ? [await processIntelligenceJob(database, summary, run, options.freeMode)]
          : await processCommentaryBatch(database, jobs, run, options.freeMode);
        // Reconciliation reads through the latest revision. One nudge covers the batch.
        const update = updates.filter((item) => item !== undefined).at(-1);
        const matchId = summary?.matchId ?? jobs[0]?.matchId;
        if (update && matchId && redis.status === 'ready')
          void redis
            .publish(
              scoreChannel(prefix, matchId),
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
        await recordBacklog(database, logger, options.includeFallbacks);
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
