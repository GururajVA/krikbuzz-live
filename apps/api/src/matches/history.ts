import type { Database } from '../platform/database.js';

export async function readDeliveryPage(
  database: Database,
  matchId: string,
  after: bigint,
  through: bigint,
  take: number,
) {
  const rows = await database.delivery.findMany({
    where: { matchId, seq: { gt: after, lte: through } },
    orderBy: { seq: 'asc' },
    take,
    select: { seq: true, event: true },
  });
  const remaining = through - after;
  const expected = remaining < BigInt(take) ? Number(remaining) : take;
  if (
    rows.length !== expected ||
    rows.some((row, index) => row.seq !== after + BigInt(index + 1))
  ) {
    throw new Error('Committed match history contains a sequence gap.');
  }
  return rows;
}
