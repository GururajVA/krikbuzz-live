import { z } from 'zod';

export const INNINGS_BALL_LIMIT = 120;
const count = z.number().int().nonnegative();
const id = z.uuid();
const date = z.iso.datetime();
export const matchIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
export const sequenceQuerySchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,15})$/)
  .transform(Number)
  .refine(Number.isSafeInteger);
export const teamSideSchema = z.enum(['HOME', 'AWAY']);
export type TeamSide = z.infer<typeof teamSideSchema>;

export const deliveryKindSchema = z.enum(['legal', 'wide', 'no_ball']);
export const runSourceSchema = z.enum(['bat', 'bye', 'leg_bye']);
export const dismissalKindSchema = z.enum(['bowled', 'caught', 'lbw', 'run_out']);
const dismissal = z.object({ kind: dismissalKindSchema, batterId: id, fielderId: id.nullable() });
export const deliveryOutcomeSchema = z.object({
  kind: deliveryKindSchema,
  runningRuns: count.max(3),
  source: runSourceSchema,
  boundary: z.union([z.literal(0), z.literal(4), z.literal(6)]),
  dismissal: dismissal.nullable(),
});
export type DeliveryOutcome = z.infer<typeof deliveryOutcomeSchema>;

const player = z.object({ id, name: z.string() });
const batter = player.extend({
  runs: count,
  balls: count,
  fours: count,
  sixes: count,
  dismissal: dismissalKindSchema.nullable(),
});
const bowler = player.extend({
  runs: count,
  legalBalls: count,
  wickets: count,
  wides: count,
  noBalls: count,
});
export const extrasSchema = z.object({ wides: count, noBalls: count, byes: count, legByes: count });
export const ballFactsSchema = deliveryOutcomeSchema.extend({
  attempt: count.positive(),
  over: count.positive(),
  legalBallInOver: count.max(6),
  strikerId: id,
  nonStrikerId: id,
  bowlerId: id,
  runs: count,
  batterRuns: count,
  extras: extrasSchema,
  freeHit: z.boolean(),
});
export type BallFacts = z.infer<typeof ballFactsSchema>;

export const inningsStateSchema = z.object({
  attempts: count,
  runs: count,
  wickets: count.max(10),
  legalBalls: count.max(INNINGS_BALL_LIMIT),
  target: count.positive().nullable(),
  endReason: z.enum(['overs', 'all_out', 'target']).nullable(),
  extras: extrasSchema,
  strikerId: id.nullable(),
  nonStrikerId: id.nullable(),
  freeHit: z.boolean(),
  batters: z.array(batter).length(11),
  bowlers: z.array(bowler).length(5),
  partnerships: z.array(z.object({ batterIds: z.tuple([id, id]), runs: count, legalBalls: count })),
  recent: z.array(ballFactsSchema).max(8),
});
export type InningsState = z.infer<typeof inningsStateSchema>;

export function formatOvers(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function runRate(runs: number, legalBalls: number): number | null {
  return legalBalls === 0 ? null : (runs * 6) / legalBalls;
}

export const inningsSummarySchema = z.object({
  id,
  number: z.union([z.literal(1), z.literal(2)]),
  battingSide: teamSideSchema,
  runs: count,
  wickets: count,
  legalBalls: count,
  overs: z.string(),
});
export type InningsSummary = z.infer<typeof inningsSummarySchema>;
export const matchResultSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('tie') }),
  z.object({ kind: z.enum(['runs', 'wickets']), winner: teamSideSchema, margin: count.positive() }),
]);
export type MatchResult = z.infer<typeof matchResultSchema>;

const team = z.object({ id, name: z.string(), side: teamSideSchema });
export const ballEventSchema = z.object({
  matchId: z.string(),
  seq: count.positive().max(Number.MAX_SAFE_INTEGER),
  cycleId: id,
  inningsId: id,
  occurredAt: date,
  delivery: ballFactsSchema,
  innings: inningsSummarySchema,
  firstInnings: inningsSummarySchema.nullable(),
  scorecard: inningsStateSchema.extend({
    currentRunRate: z.number().nullable(),
    requiredRunRate: z.number().nullable(),
  }),
  result: matchResultSchema.nullable(),
});
export type BallEvent = z.infer<typeof ballEventSchema>;
export const ballHistoryResponseSchema = z.strictObject({ balls: z.array(ballEventSchema) });
export const simulationResponseSchema = z.strictObject({
  ball: ballEventSchema.nullable(),
  nextDeliveryAt: z.iso.datetime().nullable(),
});
export const ballMessageSchema = ballEventSchema.extend({ type: z.literal('ball') });
export type BallMessage = z.infer<typeof ballMessageSchema>;

export const matchesResponseSchema = z.object({
  matches: z.array(
    z.object({
      id: z.string(),
      cycleId: id.nullable(),
      teams: z.array(team),
      latestBall: ballEventSchema.nullable(),
      nextDeliveryAt: date.nullable(),
    }),
  ),
});
export type MatchFeed = z.infer<typeof matchesResponseSchema>['matches'][number];
