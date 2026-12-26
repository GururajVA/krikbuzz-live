import { createHmac } from 'node:crypto';
import {
  askMatchRequestSchema,
  intelligenceFrameSchema,
  matchIdSchema,
  sequenceQuerySchema,
  type PublicUser,
} from '@krikbuzz/shared';
import { Router } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { authenticate } from '../auth/middleware.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { reserveAIRequest } from './admission.js';
import { answerMatch, readAnswerSnapshot, rejectUnsafeQuestion } from './answer.js';
import type { AIRunner } from './runtime.js';

export type IntelligenceOptions = { redis: Redis; prefix: string; run: AIRunner };
const idSchema = z.object({ id: matchIdSchema });
const querySchema = z.strictObject({
  seq: sequenceQuerySchema.refine((seq) => seq > 0).optional(),
});
function requireMatchId(params: unknown) {
  const parsed = idSchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, 'INVALID_MATCH_ID', 'Invalid match ID.');
  return parsed.data.id;
}

export function createIntelligenceRouter(
  database: Database,
  secret: string,
  options: IntelligenceOptions,
) {
  const router = Router({ mergeParams: true });
  const auth = authenticate(database, secret);
  router.post(
    '/ask',
    (request, response, next) => {
      if (request.get('Authorization') !== undefined) return auth(request, response, next);
      next();
    },
    async (request, response) => {
      response.setHeader('Cache-Control', 'no-store');
      const matchId = requireMatchId(request.params);
      const user = response.locals.authUser as PublicUser | undefined;
      const identity = user
        ? `user:${user.id}`
        : `ip:${request.ip ?? request.socket.remoteAddress ?? 'unknown'}`;
      const hash = createHmac('sha256', secret).update(identity).digest('hex');
      const quota = await reserveAIRequest(
        options.redis,
        `${options.prefix}:ask:actor:${hash}`,
        user ? 12 : 8,
      ).catch(() => {
        throw new ApiError(
          503,
          'ASK_ADMISSION_UNAVAILABLE',
          'Ask the Match is temporarily unavailable.',
        );
      });
      if (!quota.allowed) {
        response.setHeader('Retry-After', quota.retryAfter);
        throw new ApiError(429, 'ASK_RATE_LIMITED', 'Too many questions. Try again shortly.');
      }
      const parsed = askMatchRequestSchema.safeParse(request.body);
      if (!parsed.success)
        throw new ApiError(400, 'INVALID_QUESTION', 'Enter a question of up to 300 characters.');
      rejectUnsafeQuestion(parsed.data.question);
      const snapshot = await readAnswerSnapshot(database, matchId);
      const answer = await answerMatch(parsed.data.question, snapshot, options.run);
      response.json({ answer });
    },
  );
  router.get('/intelligence', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const id = requireMatchId(request.params);
    const query = querySchema.safeParse(request.query);
    if (!query.success)
      throw new ApiError(400, 'INVALID_SEQUENCE', 'Use a positive delivery sequence.');
    const updates = await database.$transaction(
      async (tx) => {
        const match = await tx.match.findUnique({
          where: { publicId: id },
          select: {
            id: true,
            cycles: { orderBy: { ordinal: 'desc' }, take: 1, select: { id: true } },
          },
        });
        if (!match) throw new ApiError(404, 'MATCH_NOT_FOUND', 'Match not found.');
        const base = { matchId: match.id, result: { not: Prisma.DbNull } };
        const seq = query.data.seq;
        const cycle = match.cycles[0]?.id;
        if (seq === undefined && !cycle) return [];
        const where =
          seq === undefined
            ? { ...base, delivery: { cycleId: cycle! } }
            : { ...base, seq: BigInt(seq) };
        const commentary = await tx.intelligenceJob.findMany({
          where: { ...where, kind: 'commentary' },
          orderBy: { seq: 'desc' },
          take: 40,
          select: { result: true },
        });
        const summaries = await tx.intelligenceJob.findMany({
          where: { ...(seq === undefined ? base : where), kind: 'innings_summary' },
          orderBy: { seq: 'desc' },
          take: 4,
          select: { result: true },
        });
        return [...commentary, ...summaries]
          .map(({ result }) => intelligenceFrameSchema.parse(result))
          .sort((first, second) => first.revision - second.revision);
      },
      { isolationLevel: 'RepeatableRead' },
    );
    response.json({ updates });
  });
  return router;
}
