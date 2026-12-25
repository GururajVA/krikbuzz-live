import { predictionSettlementMessageSchema, type PredictionBucket } from '@krikbuzz/shared';
import { Prisma } from '../generated/prisma/client.js';
import type { Database } from '../platform/database.js';

export function bucketForRuns(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  return runs <= 10 ? '6-10' : '11+';
}

export async function settleNextPredictionWindow(database: Database, windowId?: string) {
  const filter = windowId ? Prisma.sql`AND w.id = ${windowId}::uuid` : Prisma.empty;
  return database.$transaction(async (tx) => {
    const [window] = await tx.$queryRaw<
      {
        id: string;
        matchId: string;
        publicId: string;
        cycle: bigint;
        innings: number;
        over: number;
        status: 'ready' | 'cancel_pending';
        runs: number | null;
      }[]
    >`
      SELECT w.id, w.match_id AS "matchId", m.public_id AS "publicId", w.cycle, w.innings, w."over", w.status, w.runs
      FROM prediction_windows w JOIN matches m ON m.id = w.match_id
      WHERE w.status IN ('ready', 'cancel_pending') ${filter}
      ORDER BY w.opened_at, w.id LIMIT 1 FOR UPDATE OF w SKIP LOCKED
    `;
    if (!window) return null;

    let actualBucket: PredictionBucket | null = null;
    let affected: number;
    const status = window.status === 'ready' ? 'settled' : 'void';
    if (status === 'settled') {
      if (window.runs === null)
        throw new Error('Completed prediction window is missing the committed over total.');
      actualBucket = bucketForRuns(window.runs);
      affected = await tx.$executeRaw`
        INSERT INTO prediction_settlements (prediction_id, points)
        SELECT id, CASE WHEN bucket = ${actualBucket} THEN 10
                        WHEN bucket = '6-10' OR ${actualBucket} = '6-10' THEN 3 ELSE 0 END
        FROM predictions WHERE window_id = ${window.id}::uuid
        ON CONFLICT (prediction_id) DO NOTHING
      `;
    } else {
      affected = await tx.prediction.count({ where: { windowId: window.id } });
    }
    await tx.predictionWindow.update({
      where: { id: window.id },
      data: { status, finalizedAt: new Date() },
    });
    if (!affected) return { update: null };

    // Allocate the ancillary cursor on its own row, away from the simulator's match lock.
    const [head] = await tx.$queryRaw<{ revision: bigint }[]>`
      UPDATE prediction_streams SET revision = revision + 1 WHERE match_id = ${window.matchId}::uuid
      RETURNING revision
    `;
    if (!head) throw new Error('Could not allocate a prediction revision.');
    const event = predictionSettlementMessageSchema.parse({
      type: 'prediction_settlement',
      matchId: window.publicId,
      revision: Number(head.revision),
      cycle: Number(window.cycle),
      innings: window.innings,
      over: window.over,
      status,
      runs: window.runs,
      actualBucket,
    });
    await tx.predictionUpdate.create({
      data: { matchId: window.matchId, revision: head.revision, event },
    });
    return { update: { matchId: window.matchId, revision: event.revision } };
  });
}
