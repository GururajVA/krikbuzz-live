import { loginRequestSchema, signupRequestSchema, type AuthResponse } from '@krikbuzz/shared';
import { Router } from 'express';
import type { Redis } from 'ioredis';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { createAccounts } from './accounts.js';
import { authenticate, requireRole, signAccessToken } from './middleware.js';
import { createAuthRateLimiter } from './rate-limit.js';

export async function createAuthRouter(
  database: Database,
  redis: Redis,
  secret: string,
  ratePrefix = 'krikbuzz',
) {
  const router = Router();
  const accounts = await createAccounts(database);
  const limit = createAuthRateLimiter(redis, secret, ratePrefix);

  router.post('/auth/signup', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    await limit('signup', 'ip', request.ip ?? 'unknown', response);
    const parsed = signupRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        'INVALID_SIGNUP',
        'Enter a valid name and email, and a password with 12 or more characters and at most 72 UTF-8 bytes.',
      );
    }
    await limit('signup', 'email', parsed.data.email, response);
    const user = await accounts.signup(parsed.data);
    const body: AuthResponse = { token: signAccessToken(user.id, secret), user };
    response.status(201).json(body);
  });

  router.post('/auth/login', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    await limit('login', 'ip', request.ip ?? 'unknown', response);
    const parsed = loginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ApiError(400, 'INVALID_LOGIN', 'Enter a valid email and password.');
    }
    await limit('login', 'email', parsed.data.email, response);
    const user = await accounts.login(parsed.data);
    const body: AuthResponse = { token: signAccessToken(user.id, secret), user };
    response.status(200).json(body);
  });

  router.post('/matches/:id/simulate', authenticate(database, secret), requireRole('admin'), () => {
    throw new ApiError(501, 'SIMULATION_NOT_IMPLEMENTED', 'Simulation is not available yet.');
  });

  return router;
}
