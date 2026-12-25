import type { Prisma } from '../generated/prisma/client.js';

export async function openStartingWindows(
  tx: Prisma.TransactionClient,
  matchId: string,
  cycle: bigint,
) {
  await tx.predictionStream.createMany({ data: { matchId }, skipDuplicates: true });
  await tx.predictionWindow.createMany({
    data: [
      { matchId, cycle, innings: 1, over: 1 },
      { matchId, cycle, innings: 2, over: 1 },
      { matchId, cycle: cycle + 1n, innings: 1, over: 1 },
    ],
    skipDuplicates: true,
  });
}

type Boundary = {
  matchId: string;
  cycle: bigint;
  innings: 1 | 2;
  over: number;
  runs: number;
  firstAttempt: boolean;
  overComplete: boolean;
  inningsEnded: boolean;
  now: Date;
};

export async function recordPredictionBoundary(tx: Prisma.TransactionClient, boundary: Boundary) {
  const { matchId, cycle, innings, over, runs, firstAttempt, overComplete, inningsEnded, now } =
    boundary;
  const scope = { matchId, cycle, innings, over };

  if (firstAttempt) {
    // Updating the same row takes an exclusive row lock against prediction submissions.
    await tx.predictionWindow.updateMany({
      where: { ...scope, status: 'open' },
      data: { status: 'locked', lockedAt: now },
    });
    if (over === 1 && innings === 1) {
      // The current opener is already locked. Only its future successors are inserted here.
      await tx.predictionStream.createMany({ data: { matchId }, skipDuplicates: true });
      await tx.predictionWindow.createMany({
        data: [
          { matchId, cycle, innings: 2, over: 1 },
          { matchId, cycle: cycle + 1n, innings: 1, over: 1 },
        ],
        skipDuplicates: true,
      });
    }
    if (over < 20 && !inningsEnded) {
      await tx.predictionWindow.createMany({
        data: { ...scope, over: over + 1 },
        skipDuplicates: true,
      });
    }
  }

  if (overComplete || inningsEnded) {
    await tx.predictionWindow.updateMany({
      where: { ...scope, status: 'locked' },
      data: { status: overComplete ? 'ready' : 'cancel_pending', runs },
    });
  }
  if (inningsEnded) {
    await tx.predictionWindow.updateMany({
      where: { matchId, cycle, innings, status: 'open' },
      data: { status: 'cancel_pending' },
    });
  }
}
