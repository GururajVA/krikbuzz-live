import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { ballEventSchema, type BallEvent } from '@krikbuzz/shared';
import type { Logger } from 'pino';
import webPush from 'web-push';
import type { Database } from '../platform/database.js';
import { isPushEndpoint, type VapidConfig } from './config.js';

type WicketKey = { matchId: string; seq: bigint };
type Claim = WicketKey & { subscriptionId: string; token: string; tryCount: number };
type BrowserEndpoint = webPush.PushSubscription;
type Sender = (
  endpoint: BrowserEndpoint,
  payload: ReturnType<typeof wicketPayload>,
) => Promise<number>;
const liveWindow = 180_000;

export function wicketPayload(ball: BallEvent) {
  const wicket = ball.delivery.dismissal;
  if (!wicket) throw new Error('Wicket alert source is not a wicket');
  const name = ball.scorecard.batters.find(({ id }) => id === wicket.batterId)?.name;
  return {
    type: 'wicket',
    matchId: ball.matchId,
    seq: ball.seq,
    text: `${name ? `${name} is out. ` : ''}${ball.innings.runs}/${ball.innings.wickets} after ${ball.innings.overs} overs.`,
  };
}

export function createPushSender(config: VapidConfig, send: typeof fetch = fetch): Sender {
  return async (endpoint, payload) => {
    if (!isPushEndpoint(endpoint.endpoint)) throw new Error('Invalid push service destination');
    const topic = createHash('sha256')
      .update(`${payload.matchId}:${payload.seq}`)
      .digest('base64url')
      .slice(0, 30);
    const details = webPush.generateRequestDetails(endpoint, JSON.stringify(payload), {
      vapidDetails: config,
      contentEncoding: 'aes128gcm',
      TTL: liveWindow / 1_000,
      urgency: 'high',
      topic,
    });
    const response = await send(details.endpoint, {
      method: details.method,
      headers: details.headers,
      ...(details.body ? { body: new Uint8Array(details.body) } : {}),
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
    });
    void response.body?.cancel().catch(() => undefined);
    return response.status;
  };
}

export async function expandWicket(database: Database) {
  return database.$transaction(async (tx) => {
    const [wicket] = await tx.$queryRaw<(WicketKey & { cursor: string | null; createdAt: Date })[]>`
      SELECT match_id AS "matchId", seq, cursor, created_at AS "createdAt" FROM push_wickets
      WHERE expanded_at IS NULL AND created_at > statement_timestamp() - interval '3 minutes'
      ORDER BY created_at, match_id, seq LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    if (!wicket) return false;
    const candidates = await tx.pushSubscription.findMany({
      where: {
        matchId: wicket.matchId,
        enabled: true,
        createdAt: { lte: wicket.createdAt },
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
        ...(wicket.cursor ? { id: { gt: wicket.cursor } } : {}),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: 128,
    });
    if (candidates.length)
      await tx.pushAttempt.createMany({
        data: candidates.map(({ id }) => ({
          matchId: wicket.matchId,
          seq: wicket.seq,
          subscriptionId: id,
        })),
        skipDuplicates: true,
      });
    await tx.pushWicket.update({
      where: { matchId_seq: { matchId: wicket.matchId, seq: wicket.seq } },
      data:
        candidates.length < 128 ? { expandedAt: new Date() } : { cursor: candidates.at(-1)!.id },
    });
    return true;
  });
}

export async function claimPush(database: Database): Promise<Claim | undefined> {
  const token = randomUUID();
  const [row] = await database.$queryRaw<Omit<Claim, 'token'>[]>`
    WITH due AS (
      SELECT a.match_id, a.seq, a.subscription_id FROM push_attempts a
      JOIN push_wickets w ON (w.match_id, w.seq) = (a.match_id, a.seq)
      WHERE a.outcome IS NULL AND a.available_at <= statement_timestamp()
        AND (a.lease_until IS NULL OR a.lease_until <= statement_timestamp())
        AND w.created_at > statement_timestamp() - interval '3 minutes'
      ORDER BY a.available_at, a.match_id, a.seq, a.subscription_id
      LIMIT 1 FOR UPDATE OF a SKIP LOCKED
    )
    UPDATE push_attempts a SET lease_token = ${token}::uuid,
      lease_until = statement_timestamp() + interval '30 seconds', try_count = a.try_count + 1
    FROM due WHERE (a.match_id, a.seq, a.subscription_id) = (due.match_id, due.seq, due.subscription_id)
    RETURNING a.match_id AS "matchId", a.seq, a.subscription_id AS "subscriptionId", a.try_count AS "tryCount"
  `;
  return row && { ...row, token };
}

export async function deliverClaim(database: Database, claim: Claim, send: Sender, logger: Logger) {
  const key = {
    matchId: claim.matchId,
    seq: claim.seq,
    subscriptionId: claim.subscriptionId,
    leaseToken: claim.token,
  };
  const task = await database.pushAttempt.findFirst({
    where: key,
    select: {
      subscription: true,
      wicket: { select: { createdAt: true, delivery: { select: { event: true } } } },
    },
  });
  if (!task) return;
  const sub = task.subscription;
  const now = Date.now();
  const result = { leaseToken: null, leaseUntil: null };
  if (
    !sub.enabled ||
    sub.matchId !== claim.matchId ||
    sub.createdAt > task.wicket.createdAt ||
    (sub.expiresAt && sub.expiresAt.getTime() <= now) ||
    now - task.wicket.createdAt.getTime() >= liveWindow
  ) {
    await database.pushAttempt.updateMany({ where: key, data: { ...result, outcome: 'skipped' } });
    return;
  }
  const payload = wicketPayload(ballEventSchema.parse(task.wicket.delivery.event));
  let status: number | undefined;
  try {
    status = await send(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      payload,
    );
  } catch {
    // Do not log capability URLs, crypto material, request headers or provider bodies.
    logger.warn({ attempt: claim.tryCount }, 'Wicket push transport failed');
  }
  if (status === 404 || status === 410) {
    await database.pushSubscription.deleteMany({
      where: { id: sub.id, endpoint: sub.endpoint },
    });
    await database.pushAttempt.updateMany({ where: key, data: { ...result, outcome: 'skipped' } });
    return;
  }
  if (status && status >= 200 && status < 300) {
    await database.pushAttempt.updateMany({ where: key, data: { ...result, outcome: 'accepted' } });
    return;
  }
  if (status)
    logger.warn(
      { statusCode: status, attempt: claim.tryCount },
      'Wicket push rejected by provider',
    );
  const retry = !status || status === 429 || status >= 500;
  const wait = status === 429 ? 30_000 : 5_000 * 2 ** (claim.tryCount - 1);
  await database.pushAttempt.updateMany({
    where: key,
    data:
      retry && claim.tryCount < 4
        ? { ...result, availableAt: new Date(Date.now() + wait) }
        : { ...result, outcome: 'failed' },
  });
}

export function startPushWorker(
  database: Database,
  config: VapidConfig | undefined,
  logger: Logger,
) {
  const controller = new AbortController();
  const pause = (ms: number) =>
    sleep(ms, undefined, { signal: controller.signal }).catch(() => undefined);
  const send = config ? createPushSender(config) : undefined;
  async function fanOut() {
    let nextCleanup = 0;
    while (!controller.signal.aborted) {
      try {
        if (Date.now() >= nextCleanup) {
          const now = new Date();
          await database.pushSubscription.deleteMany({ where: { expiresAt: { lte: now } } });
          await database.pushWicket.deleteMany({
            where: { createdAt: { lt: new Date(now.getTime() - 86_400_000) } },
          });
          nextCleanup = Date.now() + 60_000;
        }
        if (!send || !(await expandWicket(database))) await pause(send ? 500 : 60_000);
      } catch {
        logger.warn('Wicket push fanout will retry');
        await pause(2_000);
      }
    }
  }
  async function consume(sender: Sender) {
    while (!controller.signal.aborted) {
      try {
        const next = await claimPush(database);
        if (next) await deliverClaim(database, next, sender, logger);
        else await pause(500);
      } catch {
        logger.warn('Wicket push delivery will retry after lease expiry');
        await pause(2_000);
      }
    }
  }
  const tasks = [fanOut(), ...(send ? Array.from({ length: 3 }, () => consume(send)) : [])];
  return {
    async close() {
      controller.abort();
      await Promise.all(tasks);
    },
  };
}
