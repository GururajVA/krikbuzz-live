import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Database } from '../platform/database.js';
import { scoreChannel } from './channels.js';

export async function publishPending(
  database: Database,
  redis: Redis,
  prefix: string,
): Promise<number> {
  if (redis.status !== 'ready') return 0;
  const token = randomUUID();
  const rows = await database.$queryRaw<{ matchId: string; seq: bigint }[]>`
    WITH due AS (
      SELECT match_id, seq FROM match_event_outbox
      WHERE published_at IS NULL AND (lease_until IS NULL OR lease_until <= clock_timestamp())
      ORDER BY created_at, match_id, seq
      LIMIT 64 FOR UPDATE SKIP LOCKED
    )
    UPDATE match_event_outbox AS item
    SET lease_token = ${token}::uuid, lease_until = clock_timestamp() + interval '5 seconds'
    FROM due WHERE item.match_id = due.match_id AND item.seq = due.seq
    RETURNING item.match_id AS "matchId", item.seq
  `;
  if (!rows.length) return 0;

  // A failed or interrupted publish leaves the lease eligible for retry. Duplicates are advisory.
  const pipe = redis.pipeline();
  for (const row of rows) {
    pipe.publish(
      scoreChannel(prefix, row.matchId),
      JSON.stringify({ version: 1, seq: Number(row.seq) }),
    );
  }
  const results = await pipe.exec();
  if (!results || results.length !== rows.length || results.some(([error]) => error)) {
    throw new Error('Redis did not acknowledge the outbox batch.');
  }
  const acknowledged = await database.matchEventOutbox.updateMany({
    where: { leaseToken: token },
    data: { publishedAt: new Date(), leaseToken: null, leaseUntil: null },
  });
  return acknowledged.count;
}
