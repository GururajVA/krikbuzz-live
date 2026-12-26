import { z } from 'zod';

const position = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const noticeSchema = z.union([
  z.strictObject({ version: z.literal(1), seq: position }),
  z.strictObject({ version: z.literal(1), predictionRevision: position }),
  z.strictObject({ version: z.literal(1), chatSeq: position }),
  z.strictObject({ version: z.literal(1), intelligenceRevision: position }),
]);

export function scoreChannel(prefix: string, matchId: string) {
  return `${prefix}:v1:score:${matchId}`;
}

export function chatChannel(prefix: string, matchId: string) {
  return `${prefix}:v1:chat:${matchId}`;
}
