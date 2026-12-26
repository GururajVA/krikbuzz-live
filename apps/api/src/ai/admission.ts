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

const reserveEditorial = `
if redis.call('EXISTS', KEYS[3]) == 1 then return 0 end
for idx = 1, 2 do
  if tonumber(redis.call('GET', KEYS[idx]) or '0') >= tonumber(ARGV[idx]) then return 0 end
end
for idx, duration in ipairs({60, 86400}) do
  if redis.call('INCR', KEYS[idx]) == 1 then redis.call('EXPIRE', KEYS[idx], duration) end
end
return 1
`;

export async function reserveEditorialRequest(
  redis: Redis,
  key: string,
  minuteLimit: number,
  dayLimit: number,
) {
  return (
    (await redis.eval(
      reserveEditorial,
      3,
      `${key}:minute`,
      `${key}:day`,
      `${key}:cooldown`,
      minuteLimit,
      dayLimit,
    )) === 1
  );
}

const extendCooldown = `
if redis.call('TTL', KEYS[1]) < tonumber(ARGV[1]) then
  redis.call('SET', KEYS[1], 1, 'EX', ARGV[1])
end
return 1
`;

export async function holdEditorialRequests(redis: Redis, key: string, seconds: number) {
  await redis.eval(extendCooldown, 1, `${key}:cooldown`, seconds);
}
