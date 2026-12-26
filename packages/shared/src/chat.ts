import { z } from 'zod';

export const MAX_CHAT_CHARACTERS = 280;
export const chatRequestSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .refine((text) => !text.includes('\0') && Array.from(text).length <= MAX_CHAT_CHARACTERS),
});

export const chatMessageSchema = z.object({
  matchId: z.string(),
  seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  authorName: z.string(),
  text: z.string(),
  createdAt: z.iso.datetime(),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export const chatFrameSchema = chatMessageSchema.extend({ type: z.literal('chat') });
export const chatResponseSchema = z.object({ message: chatMessageSchema });
export const chatHistorySchema = z.object({
  messages: z.array(chatMessageSchema),
  nextBefore: z.number().int().positive().nullable(),
});
