import { z } from 'zod';

export const predictionBucketSchema = z.enum(['0-5', '6-10', '11+']);
export type PredictionBucket = z.infer<typeof predictionBucketSchema>;
const innings = z.union([z.literal(1), z.literal(2)]);
const over = z.number().int().min(1).max(20);
const cycle = z.number().int().positive();
const revision = z.number().int().positive();
export const predictionRequestSchema = z.strictObject({
  innings,
  over,
  bucket: predictionBucketSchema,
});
export type PredictionRequest = z.infer<typeof predictionRequestSchema>;
const windowStatus = z.enum(['open', 'locked', 'ready', 'cancel_pending', 'settled', 'void']);
export const predictionWindowSchema = z.object({
  id: z.uuid(),
  cycle,
  innings,
  over,
  status: windowStatus,
});
export const predictionPickSchema = z.object({
  id: z.uuid(),
  window: predictionWindowSchema,
  bucket: predictionBucketSchema,
  points: z.union([z.literal(0), z.literal(3), z.literal(10)]).nullable(),
});
export const predictionResponseSchema = z.object({ prediction: predictionPickSchema });
export const predictionWindowsResponseSchema = z.object({
  cycle: cycle.nullable(),
  windows: z.array(predictionWindowSchema),
  picks: z.array(predictionPickSchema),
});
export type PredictionWindowView = z.infer<typeof predictionWindowSchema>;

export const leaderboardResponseSchema = z.object({
  cycle: cycle.nullable(),
  leaderboard: z.array(
    z.object({
      userId: z.uuid(),
      name: z.string(),
      points: z.number().int().nonnegative(),
      rank: z.number().int().positive(),
      correctPredictions: z.number().int().nonnegative(),
      settledPredictions: z.number().int().positive(),
      accuracy: z.number().min(0).max(100),
    }),
  ),
});

export const predictionSettlementMessageSchema = z.object({
  type: z.literal('prediction_settlement'),
  matchId: z.string(),
  revision,
  cycle,
  innings,
  over,
  status: z.enum(['settled', 'void']),
  runs: z.number().int().nonnegative().nullable(),
  actualBucket: predictionBucketSchema.nullable(),
});
export const leaderboardMessageSchema = z.object({
  type: z.literal('leaderboard_update'),
  matchId: z.string(),
  revision,
  cycle,
});
export type PredictionSettlementMessage = z.infer<typeof predictionSettlementMessageSchema>;
