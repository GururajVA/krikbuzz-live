import { z } from 'zod';

export const noticeSchema = z.object({
  version: z.literal(1),
  seq: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
});

export function scoreChannel(prefix: string, matchId: string) {
  return `${prefix}:v1:score:${matchId}`;
}
