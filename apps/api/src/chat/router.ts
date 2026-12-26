import {
  chatRequestSchema,
  matchIdSchema,
  sequenceQuerySchema,
  type PublicUser,
} from '@krikbuzz/shared';
import { Router } from 'express';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { z } from 'zod';
import { authenticate } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { chatChannel } from '../realtime/channels.js';
import { acquireChatRequest, attemptChat } from './admission.js';
import type { createModerationService } from './moderation.js';
import { appendApprovedChat, findChatRequest, readChatHistory, resolveChatMatch } from './store.js';

export type ChatOptions = {
  redis: Redis;
  prefix: string;
  logger: Logger;
  moderate: ReturnType<typeof createModerationService>;
};
const paramsSchema = z.object({ id: matchIdSchema });
const pageSchema = z.strictObject({
  before: sequenceQuerySchema.optional(),
  limit: sequenceQuerySchema.refine((limit) => limit >= 1 && limit <= 100).optional(),
});

function matchId(params: unknown) {
  const parsed = paramsSchema.safeParse(params);
  if (!parsed.success) throw new ApiError(400, 'INVALID_MATCH_ID', 'Invalid match ID.');
  return parsed.data.id;
}

export function createChatRouter(database: Database, secret: string, options: ChatOptions) {
  const router = Router({ mergeParams: true });
  const { redis, prefix, logger, moderate } = options;

  router.get('/chat', async (request, response) => {
    const page = pageSchema.safeParse(request.query);
    if (!page.success)
      throw new ApiError(
        400,
        'INVALID_CHAT_PAGE',
        'Use a valid sequence and a page size from 1 to 100.',
      );
    const match = await resolveChatMatch(database, matchId(request.params));
    response.setHeader('Cache-Control', 'no-store');
    response.json(await readChatHistory(database, match, page.data.before, page.data.limit ?? 30));
  });

  router.post('/chat', authenticate(database, secret), async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const user = response.locals.authUser as PublicUser;
    const match = await resolveChatMatch(database, matchId(request.params));
    const retry = await attemptChat(redis, prefix, match.id, user.id);
    if (retry !== undefined) {
      response.setHeader('Retry-After', retry);
      throw new ApiError(429, 'CHAT_RATE_LIMITED', 'Too many messages. Try again shortly.');
    }
    const input = chatRequestSchema.safeParse(request.body);
    if (!input.success)
      throw new ApiError(
        400,
        'INVALID_CHAT_MESSAGE',
        'Enter a plain-text message from 1 to 280 characters.',
      );
    const key = z.uuid().optional().safeParse(request.get('Idempotency-Key'));
    if (!key.success)
      throw new ApiError(400, 'INVALID_CHAT_REQUEST_ID', 'Idempotency-Key must be a UUID.');

    const { text } = input.data;
    const requestId = key.data?.toLowerCase();
    let release: Awaited<ReturnType<typeof acquireChatRequest>>;
    if (requestId) {
      const existing = await findChatRequest(database, match, user.id, requestId, text);
      if (existing) {
        response.status(200).json({ message: existing });
        return;
      }
      release = await acquireChatRequest(redis, prefix, match.id, user.id, requestId);
      if (!release) {
        response.setHeader('Retry-After', 1);
        throw new ApiError(
          409,
          'CHAT_REQUEST_IN_PROGRESS',
          'This message is being reviewed. Try again shortly.',
        );
      }
    }

    try {
      if (requestId) {
        const existing = await findChatRequest(database, match, user.id, requestId, text);
        if (existing) {
          response.status(200).json({ message: existing });
          return;
        }
      }
      const decision = await moderate(text);
      if (decision.verdict === 'reject')
        throw new ApiError(422, 'CHAT_REJECTED', 'This message does not meet the fan chat rules.');
      const result = await appendApprovedChat(database, match, user, text, requestId);
      if (result.created && redis.status === 'ready') {
        void redis
          .publish(
            chatChannel(prefix, match.id),
            JSON.stringify({ version: 1, chatSeq: result.message.seq }),
          )
          .catch(() => logger.warn('Chat notice will be recovered from PostgreSQL.'));
      }
      response.status(result.created ? 201 : 200).json({ message: result.message });
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 503)
        response.setHeader('Retry-After', 2);
      throw error;
    } finally {
      if (release)
        void release().catch(() => logger.warn('Chat request lease will expire in Redis.'));
    }
  });

  return router;
}
