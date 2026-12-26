import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { ApiError } from '../http/errors.js';

const windowMs = 10_000;
const maxAttempts = 5;
// One Redis time source, one sorted set, and one atomic decision across all API replicas.
const rollingLimit = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local window = tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[2]) then
  local first = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, math.max(1, tonumber(first[2]) + window - now)}
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return {1, 0}
`;
const resultSchema = z.tuple([
  z.union([z.literal(0), z.literal(1)]),
  z.number().int().nonnegative(),
]);
const releaseLease = `
if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0
`;

function admissionUnavailable() {
  return new ApiError(
    503,
    'CHAT_ADMISSION_UNAVAILABLE',
    'Chat is temporarily unavailable. Try again shortly.',
  );
}

export async function attemptChat(redis: Redis, prefix: string, matchId: string, userId: string) {
  try {
    const [allowed, waitMs] = resultSchema.parse(
      await redis.eval(
        rollingLimit,
        1,
        `${prefix}:chat:rate:${matchId}:${userId}`,
        windowMs,
        maxAttempts,
        randomUUID(),
      ),
    );
    return allowed ? undefined : Math.max(1, Math.ceil(waitMs / 1_000));
  } catch {
    throw admissionUnavailable();
  }
}

export async function acquireChatRequest(
  redis: Redis,
  prefix: string,
  matchId: string,
  userId: string,
  requestId: string,
) {
  const key = `${prefix}:chat:active:${matchId}:${userId}:${requestId}`;
  const owner = randomUUID();
  try {
    const acquired = await redis.set(key, owner, 'PX', 30_000, 'NX');
    if (acquired !== 'OK') return undefined;
    return () => redis.eval(releaseLease, 1, key, owner);
  } catch {
    throw admissionUnavailable();
  }
}
