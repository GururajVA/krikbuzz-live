import type { Redis } from 'ioredis';
import { z } from 'zod';

const check = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
if count < limit then
  count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('PEXPIRE', KEYS[1], 60000) end
  return {1, 0}
end
return {0, math.max(1, redis.call('PTTL', KEYS[1]))}
`;
const result = z.tuple([z.union([z.literal(0), z.literal(1)]), z.number().int()]);

export async function reserveAIRequest(redis: Redis, key: string, limit: number) {
  const [allowed, ms] = result.parse(await redis.eval(check, 1, key, limit));
  return { allowed: allowed === 1, retryAfter: Math.max(1, Math.ceil(ms / 1_000)) };
}
