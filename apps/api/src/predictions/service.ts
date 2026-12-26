import {
  leaderboardResponseSchema,
  predictionPickSchema,
  predictionWindowSchema,
  type PredictionRequest,
  type PredictionWindowView,
} from '@krikbuzz/shared';
import { Prisma, type PredictionWindow } from '../generated/prisma/client.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';

type Scope = { id: string; cycle: bigint };
async function findMatch(tx: Prisma.TransactionClient, publicId: string): Promise<Scope> {
  const match = await tx.match.findUnique({
    where: { publicId },
    select: { id: true, lastCycleOrdinal: true },
  });
  if (!match) throw new ApiError(404, 'MATCH_NOT_FOUND', 'Match not found.');
  return { id: match.id, cycle: match.lastCycleOrdinal };
}

function view(
  window: Pick<PredictionWindow, 'id' | 'cycle' | 'innings' | 'over' | 'status'>,
): PredictionWindowView {
  return predictionWindowSchema.parse({ ...window, cycle: Number(window.cycle) });
}

function stale(): never {
  throw new ApiError(
    409,
    'STALE_PREDICTION_WINDOW',
    'That prediction window is no longer current. Refresh the eligible overs.',
  );
}

export function submitPrediction(
  database: Database,
  publicId: string,
  userId: string,
  input: PredictionRequest,
  windowId?: string,
) {
  return database.$transaction(async (tx) => {
    const match = await findMatch(tx, publicId);
    if (
      !windowId &&
      (await tx.predictionWindow.count({
        where: {
          matchId: match.id,
          cycle: { lt: match.cycle },
          innings: input.innings,
          over: input.over,
        },
        take: 1,
      }))
    ) {
      throw new ApiError(
        428,
        'PREDICTION_WINDOW_REQUIRED',
        'Refresh the eligible overs and include the prediction window ID.',
      );
    }

    const identity = windowId
      ? Prisma.sql`id = ${windowId}::uuid`
      : Prisma.sql`cycle = ${match.cycle}`;
    const [window] = await tx.$queryRaw<
      Pick<PredictionWindow, 'id' | 'cycle' | 'innings' | 'over' | 'status'>[]
    >`
      SELECT id, cycle, innings, "over", status
      FROM prediction_windows
      WHERE match_id = ${match.id}::uuid AND ${identity}
        AND innings = ${input.innings} AND "over" = ${input.over}
      FOR SHARE
    `;
    if (!window) {
      if (windowId) stale();
      const innings = await tx.innings.findFirst({
        where: { number: input.innings, cycle: { matchId: match.id, ordinal: match.cycle } },
        select: {
          endedAt: true,
          overs: { where: { number: input.over }, select: { attempts: true } },
        },
      });
      if (innings?.endedAt) stale();
      if (innings?.overs.some(({ attempts }) => attempts > 0)) {
        throw new ApiError(409, 'PREDICTION_LOCKED', 'This over has already started.');
      }
      throw new ApiError(409, 'PREDICTION_NOT_OPEN', 'This over is not open for predictions.');
    }

    // Read the current scope after taking the same row lock that starts or cancels the window.
    const current = await findMatch(tx, publicId);
    if (
      window.cycle < current.cycle ||
      window.cycle > current.cycle + 1n ||
      window.status === 'void' ||
      window.status === 'cancel_pending'
    )
      stale();
    if (window.status !== 'open')
      throw new ApiError(409, 'PREDICTION_LOCKED', 'This over has already started.');

    const [accepted] = await tx.prediction.createManyAndReturn({
      data: { userId, windowId: window.id, bucket: input.bucket },
      skipDuplicates: true,
      select: { id: true, bucket: true },
    });
    if (!accepted)
      throw new ApiError(409, 'DUPLICATE_PREDICTION', 'You already predicted this over.');
    return predictionPickSchema.parse({ ...accepted, window: view(window), points: null });
  });
}

export function readPredictionWindows(database: Database, publicId: string, userId?: string) {
  return database.$transaction(
    async (tx) => {
      const match = await findMatch(tx, publicId);
      const scope = { matchId: match.id, cycle: { in: [match.cycle, match.cycle + 1n] } };
      const windowFields = {
        id: true,
        cycle: true,
        innings: true,
        over: true,
        status: true,
      } as const;
      const windows = await tx.predictionWindow.findMany({
        where: { ...scope, status: 'open' },
        orderBy: [{ cycle: 'asc' }, { innings: 'asc' }, { over: 'asc' }],
        select: windowFields,
      });
      // Both reads share one transactional connection and the same repeatable snapshot.
      const picks = userId
        ? await tx.prediction.findMany({
            where: {
              userId,
              window: {
                matchId: match.id,
                cycle: { gte: match.cycle > 1n ? match.cycle - 1n : 1n },
              },
            },
            orderBy: { acceptedAt: 'desc' },
            take: 10,
            select: {
              id: true,
              bucket: true,
              window: { select: windowFields },
              settlement: { select: { points: true } },
            },
          })
        : [];
      return {
        cycle: match.cycle > 0n ? Number(match.cycle) : null,
        windows: windows.map(view),
        picks: picks.map(({ id, bucket, window, settlement }) =>
          predictionPickSchema.parse({
            id,
            bucket,
            window: view(window),
            points: settlement?.points ?? null,
          }),
        ),
      };
    },
    { isolationLevel: 'RepeatableRead' },
  );
}

export function readLeaderboard(database: Database, publicId: string) {
  return database.$transaction(
    async (tx) => {
      const match = await findMatch(tx, publicId);
      const leaderboard = await tx.$queryRaw`
      WITH totals AS (
        SELECT u.id AS "userId", u.name, SUM(s.points)::int AS points,
          COUNT(*) FILTER (WHERE s.points = 10)::int AS "correctPredictions",
          COUNT(*)::int AS "settledPredictions"
        FROM prediction_settlements s
        JOIN predictions p ON p.id = s.prediction_id
        JOIN prediction_windows w ON w.id = p.window_id
        JOIN users u ON u.id = p.user_id
        WHERE w.match_id = ${match.id}::uuid AND w.cycle = ${match.cycle} AND w.status = 'settled'
        GROUP BY u.id, u.name
      )
      SELECT totals.*, (RANK() OVER (ORDER BY points DESC))::int AS rank,
        ROUND(100.0 * "correctPredictions" / "settledPredictions", 2)::float8 AS accuracy
      FROM totals ORDER BY points DESC, "userId" ASC
    `;
      return leaderboardResponseSchema.parse({
        cycle: match.cycle > 0n ? Number(match.cycle) : null,
        leaderboard,
      });
    },
    { isolationLevel: 'RepeatableRead' },
  );
}
