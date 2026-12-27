import {
  formatOvers,
  inningsStateSchema,
  type BallEvent,
  type InningsState,
  type InningsSummary,
  type TeamSide,
} from '@krikbuzz/shared';
import type { Prisma } from '../generated/prisma/client.js';
import type { Database } from '../platform/database.js';
import { recordPredictionBoundary } from '../predictions/windows.js';
import { generateDelivery } from './generator.js';
import { applyDelivery, inningsCard, matchResult, otherSide, startInnings } from './scoring.js';

export const DELIVERY_INTERVAL_MS = 2_000;
type Options = {
  now?: () => Date;
  intervalMs?: number | undefined;
  generate?: typeof generateDelivery;
  beforeCommit?: (seq: number) => void;
};
type AdvanceResult =
  | { status: 'missing' }
  | { status: 'idle'; nextDeliveryAt: Date | null }
  | { status: 'committed'; ball: BallEvent; nextDeliveryAt: Date };

const cycleInclude = {
  teams: { include: { players: { orderBy: { battingOrder: 'asc' } } } },
  innings: { orderBy: { number: 'asc' } },
} as const satisfies Prisma.MatchCycleInclude;
type Cycle = Prisma.MatchCycleGetPayload<{ include: typeof cycleInclude }>;

function summarize(
  id: string,
  number: 1 | 2,
  battingSide: TeamSide,
  state: InningsState,
): InningsSummary {
  return {
    id,
    number,
    battingSide,
    runs: state.runs,
    wickets: state.wickets,
    legalBalls: state.legalBalls,
    overs: formatOvers(state.legalBalls),
  };
}

async function rollOver(tx: Prisma.TransactionClient, previous: Cycle, now: Date): Promise<Cycle> {
  return tx.matchCycle.create({
    data: {
      matchId: previous.matchId,
      ordinal: previous.ordinal + 1n,
      seed: previous.seed + 1n,
      rulesVersion: previous.rulesVersion,
      generatorVersion: previous.generatorVersion,
      firstBattingSide: otherSide(previous.firstBattingSide),
      startedAt: now,
      teams: {
        create: previous.teams.map((team) => ({
          side: team.side,
          teamId: team.teamId,
          displayName: team.displayName,
          players: {
            create: team.players.map((player) => ({
              playerId: player.playerId,
              displayName: player.displayName,
              battingOrder: player.battingOrder,
              bowlingOrder: player.bowlingOrder,
            })),
          },
        })),
      },
    },
    include: cycleInclude,
  });
}

export async function advanceMatch(
  database: Database,
  publicId: string,
  options: Options = {},
): Promise<AdvanceResult> {
  return database.$transaction(async (tx) => {
    const [match] = await tx.$queryRaw<
      {
        id: string;
        seq: bigint;
        ordinal: bigint;
        nextDeliveryAt: Date | null;
      }[]
    >`
      SELECT id, current_event_seq AS seq, last_cycle_ordinal AS ordinal,
        next_delivery_at AS "nextDeliveryAt"
      FROM matches WHERE public_id = ${publicId} FOR UPDATE
    `;
    if (!match) return { status: 'missing' };

    const now =
      options.now?.() ??
      (await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`)[0]?.now;
    if (!now) throw new Error('PostgreSQL did not return a simulation clock.');
    if (match.nextDeliveryAt && match.nextDeliveryAt > now) {
      return { status: 'idle', nextDeliveryAt: match.nextDeliveryAt };
    }
    let cycle = await tx.matchCycle.findUnique({
      where: { matchId_ordinal: { matchId: match.id, ordinal: match.ordinal } },
      include: cycleInclude,
    });
    if (!cycle) return { status: 'idle', nextDeliveryAt: null };
    if (cycle.endedAt) cycle = await rollOver(tx, cycle, now);

    const [first, second] = cycle.innings;
    const number = first?.endedAt ? 2 : 1;
    const battingSide = number === 1 ? cycle.firstBattingSide : otherSide(cycle.firstBattingSide);
    const existing = number === 2 ? second : first;
    const batting = cycle.teams.find((team) => team.side === battingSide);
    const fielding = cycle.teams.find((team) => team.side !== battingSide);
    if (!batting || !fielding || (number === 2 && !first))
      throw new Error('Invalid fixture roster or innings.');
    const firstState = number === 2 && first ? inningsStateSchema.parse(first.state) : null;
    const asPlayer = (player: { playerId: string; displayName: string }) => ({
      id: player.playerId,
      name: player.displayName,
    });
    const previous = existing
      ? inningsStateSchema.parse(existing.state)
      : startInnings(
          batting.players.map(asPlayer),
          fielding.players
            .filter((player) => player.bowlingOrder !== null)
            .sort((left, right) => (left.bowlingOrder ?? 0) - (right.bowlingOrder ?? 0))
            .map(asPlayer),
          firstState ? firstState.runs + 1 : null,
        );
    const outcome = (options.generate ?? generateDelivery)({
      seed: cycle.seed,
      inningsNumber: number,
      state: previous,
      fielderIds: fielding.players.map((player) => player.playerId),
    });
    const { state, ball } = applyDelivery(previous, outcome);
    const inningsData = { state, endedAt: state.endReason ? now : null };
    const innings = existing
      ? await tx.innings.update({
          where: { id: existing.id },
          data: inningsData,
          select: { id: true },
        })
      : await tx.innings.create({
          data: { ...inningsData, cycleId: cycle.id, number, battingSide, startedAt: now },
          select: { id: true },
        });

    const overEndedAt = state.endReason || ball.legalBallInOver === 6 ? now : null;
    const legal = Number(ball.kind === 'legal');
    const overState = await tx.overState.upsert({
      where: { inningsId_number: { inningsId: innings.id, number: ball.over } },
      create: {
        inningsId: innings.id,
        number: ball.over,
        startedAt: now,
        endedAt: overEndedAt,
        attempts: 1,
        legalBalls: legal,
        runs: ball.runs,
      },
      update: {
        endedAt: overEndedAt,
        attempts: { increment: 1 },
        legalBalls: { increment: legal },
        runs: { increment: ball.runs },
      },
      select: { runs: true },
    });
    await recordPredictionBoundary(tx, {
      matchId: match.id,
      cycle: cycle.ordinal,
      innings: number,
      over: ball.over,
      runs: overState.runs,
      firstAttempt: previous.recent.at(-1)?.over !== ball.over,
      overComplete: ball.legalBallInOver === 6,
      inningsEnded: state.endReason !== null,
      now,
    });

    const seq = match.seq + 1n;
    if (seq > BigInt(Number.MAX_SAFE_INTEGER))
      throw new Error('Match stream has exhausted its supported sequence range.');
    const result = matchResult(state, battingSide);
    const event: BallEvent = {
      matchId: publicId,
      seq: Number(seq),
      cycleId: cycle.id,
      inningsId: innings.id,
      occurredAt: now.toISOString(),
      delivery: ball,
      innings: summarize(innings.id, number, battingSide, state),
      firstInnings:
        first && firstState ? summarize(first.id, 1, first.battingSide, firstState) : null,
      scorecard: inningsCard(state),
      result,
    };
    await tx.delivery.create({
      data: {
        matchId: match.id,
        seq,
        cycleId: cycle.id,
        inningsId: innings.id,
        overNumber: ball.over,
        attempt: ball.attempt,
        kind: ball.kind,
        runningRuns: ball.runningRuns,
        runSource: ball.source,
        boundary: ball.boundary,
        strikerId: ball.strikerId,
        nonStrikerId: ball.nonStrikerId,
        bowlerId: ball.bowlerId,
        dismissalKind: ball.dismissal?.kind ?? null,
        dismissedId: ball.dismissal?.batterId ?? null,
        fielderId: ball.dismissal?.fielderId ?? null,
        occurredAt: now,
        event,
      },
    });
    await tx.matchEventOutbox.create({ data: { matchId: match.id, seq } });
    if (result)
      await tx.matchCycle.update({ where: { id: cycle.id }, data: { result, endedAt: now } });

    const nextDeliveryAt = new Date(now.getTime() + (options.intervalMs ?? DELIVERY_INTERVAL_MS));
    await tx.match.update({
      where: { id: match.id },
      data: { currentEventSeq: seq, lastCycleOrdinal: cycle.ordinal, nextDeliveryAt },
    });
    options.beforeCommit?.(event.seq);
    return { status: 'committed', ball: event, nextDeliveryAt };
  });
}
