import { z } from 'zod';

const sequence = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const askMatchRequestSchema = z.strictObject({
  question: z.string().trim().min(1).max(300),
});
export const askMatchResponseSchema = z.strictObject({ answer: z.string().min(1) });
const common = {
  matchId: z.string(),
  cycleId: z.uuid(),
  inningsId: z.uuid(),
  seq: sequence,
  source: z.enum(['generated', 'fallback']),
  revision: sequence,
};
export const intelligenceFrameSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...common, type: z.literal('commentary'), text: z.string().min(1).max(500) }),
  z.strictObject({
    ...common,
    type: z.literal('innings_summary'),
    innings: z.union([z.literal(1), z.literal(2)]),
    highlights: z.tuple([z.string().min(1), z.string().min(1), z.string().min(1)]),
  }),
]);
export type IntelligenceFrame = z.infer<typeof intelligenceFrameSchema>;
export const intelligenceResponseSchema = z.strictObject({
  updates: z.array(intelligenceFrameSchema),
});
