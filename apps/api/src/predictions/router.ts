import { matchIdSchema, predictionRequestSchema, type PublicUser } from '@krikbuzz/shared';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { readLeaderboard, readPredictionWindows, submitPrediction } from './service.js';

function matchId(value: unknown) {
  const parsed = z.object({ id: matchIdSchema }).safeParse(value);
  if (!parsed.success) throw new ApiError(400, 'INVALID_MATCH_ID', 'Invalid match ID.');
  return parsed.data.id;
}

const windowTag = z
  .string()
  .regex(/^"[^"]+"$/)
  .transform((value) => value.slice(1, -1))
  .pipe(z.uuid())
  .optional();

export function createPredictionRouter(database: Database, secret: string) {
  const router = Router({ mergeParams: true });
  const identify = authenticate(database, secret);

  router.post('/predictions', identify, requireRole('fan'), async (request, response) => {
    const input = predictionRequestSchema.safeParse(request.body);
    if (!input.success)
      throw new ApiError(400, 'INVALID_PREDICTION', 'Choose a valid innings, over and bucket.');
    const tag = windowTag.safeParse(request.get('If-Match'));
    if (!tag.success)
      throw new ApiError(
        400,
        'INVALID_PREDICTION_WINDOW',
        'If-Match must contain the quoted window ID.',
      );
    const user = response.locals.authUser as PublicUser;
    const prediction = await submitPrediction(
      database,
      matchId(request.params),
      user.id,
      input.data,
      tag.data,
    );
    response.setHeader('Cache-Control', 'no-store');
    response.status(201).json({ prediction });
  });

  router.get(
    '/predictions',
    (request, response, next) => {
      if (request.get('Authorization') !== undefined) return identify(request, response, next);
      next();
    },
    async (request, response) => {
      const user = response.locals.authUser as PublicUser | undefined;
      const windows = await readPredictionWindows(database, matchId(request.params), user?.id);
      response.setHeader('Cache-Control', 'no-store');
      response.json(windows);
    },
  );

  router.get('/leaderboard', async (request, response) => {
    const standings = await readLeaderboard(database, matchId(request.params));
    response.setHeader('Cache-Control', 'no-store');
    response.json(standings);
  });

  return router;
}
