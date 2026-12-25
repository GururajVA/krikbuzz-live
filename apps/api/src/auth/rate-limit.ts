import { createHmac } from 'node:crypto';
import type { Response } from 'express';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { ApiError } from '../http/errors.js';

const windowMs = 15 * 60 * 1000;
const counter = z.tuple([z.number().int().positive(), z.number().int().nonnegative()]);
const increment = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return { count, redis.call('PTTL', KEYS[1]) }
`;

export function createAuthRateLimiter(redis: Redis, secret: string, prefix: string) {
  return async (
    action: 'signup' | 'login',
    scope: 'ip' | 'email',
    value: string,
    response: Response,
  ): Promise<void> => {
    const digest = createHmac('sha256', secret).update(value).digest('hex');
    const key = `${prefix}:auth:${action}:${scope}:${digest}`;
    let result: unknown;
    try {
      result = await redis.eval(increment, 1, key, windowMs);
    } catch {
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.');
    }
    const parsed = counter.safeParse(result);
    if (!parsed.success) {
      throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.');
    }
    const [attempts, ttl] = parsed.data;
    if (attempts > (scope === 'email' ? 10 : 100)) {
      response.setHeader('Retry-After', Math.max(1, Math.ceil(ttl / 1000)));
      throw new ApiError(429, 'AUTH_RATE_LIMITED', 'Too many attempts. Try again later.');
    }
  };
}
