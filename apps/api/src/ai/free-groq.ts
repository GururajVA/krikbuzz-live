import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { holdEditorialRequests } from './admission.js';
import {
  AIProviderError,
  groqCompletionLimit,
  verifiedGroqModel,
  type AIProvider,
} from './provider.js';
import type { AIAttempt } from './runtime.js';

export const freeGroqLimits = {
  requestsPerMinute: 8,
  requestsPerDay: 90,
  tokensPerMinute: 7_200,
  tokensPerDay: 180_000,
};

const pools = {
  chat: { requests: 65, tokenPercent: 60, spacingMs: 0 },
  ask: { requests: 10, tokenPercent: 20, spacingMs: 0 },
  commentary: { requests: 10, tokenPercent: 13, spacingMs: 120 * 60_000 },
  summary: { requests: 5, tokenPercent: 7, spacingMs: 240 * 60_000 },
};

type Workload = keyof typeof pools;
const workloadByTask = new Map<string, Workload>([
  ['chat_moderation', 'chat'],
  ['match_question_intent', 'ask'],
  ['ball_commentary', 'commentary'],
  ['commentary_batch', 'commentary'],
  ['innings_highlights', 'summary'],
]);

// The list is bounded by the daily admission cap. Keep the full reservation for
// the minute window. Only metered responses can reduce the charge for the day.
const reserve = `
if redis.call('EXISTS', KEYS[3]) == 1 then return 0 end
local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local cutoff = now - 86400000
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', cutoff)
if #expired > 0 then
  redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', cutoff)
  redis.call('HDEL', KEYS[2], unpack(expired))
end

local workload, member = ARGV[1], ARGV[2]
local tokens = tonumber(ARGV[3])
local rpm, rpd, tpm, tpd = tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6]), tonumber(ARGV[7])
local poolRequests, poolTokens, spacing = tonumber(ARGV[8]), tonumber(ARGV[9]), tonumber(ARGV[10])
local entries = redis.call('ZRANGE', KEYS[1], 0, -1, 'WITHSCORES')
if #entries / 2 >= rpd then return 0 end
local minuteRequests, minuteTokens, dayTokens, usedPool, usedPoolTokens = 0, 0, 0, 0, 0
for i = 1, #entries, 2 do
  local entry, timestamp = entries[i], tonumber(entries[i + 1])
  local entryWorkload, reservation = string.match(entry, '^([^|]+)|(%d+)|')
  local reserved = tonumber(reservation)
  local charged = tonumber(redis.call('HGET', KEYS[2], entry)) or reserved
  dayTokens = dayTokens + charged
  if timestamp > now - 60000 then
    minuteRequests = minuteRequests + 1
    minuteTokens = minuteTokens + math.max(reserved, charged)
  end
  if entryWorkload == workload then
    usedPool = usedPool + 1
    usedPoolTokens = usedPoolTokens + charged
    if spacing > 0 and timestamp > now - spacing then return 0 end
  end
end

if minuteRequests >= rpm or minuteTokens + tokens > tpm or dayTokens + tokens > tpd
   or usedPool >= poolRequests or usedPoolTokens + tokens > poolTokens then return 0 end
-- Background calls leave at least one request slot and half the minute token
-- budget available for interactive work.
if spacing > 0 and (minuteRequests + 1 >= rpm or minuteTokens + tokens > math.floor(tpm / 2))
  then return 0 end

redis.call('ZADD', KEYS[1], now, member)
redis.call('PEXPIRE', KEYS[1], 86400000)
redis.call('PEXPIRE', KEYS[2], 86400000)
return 1
`;

const reconcile = `
if redis.call('ZSCORE', KEYS[1], ARGV[1]) then
  redis.call('HSET', KEYS[2], ARGV[1], ARGV[2])
  redis.call('PEXPIRE', KEYS[2], 86400000)
end
return 1
`;

export function createFreeGroqAdmission(redis: Redis, prefix: string, limits = freeGroqLimits) {
  const key = `${prefix}:ai:groq-free`;
  const attempts = `${key}:attempts`;
  const metered = `${key}:metered`;
  return {
    async reserve(workload: Workload, tokens: number) {
      const pool = pools[workload];
      const member = `${workload}|${tokens}|${randomUUID()}`;
      // Use one connection for the reservation and local AOF confirmation.
      // This client must be separate from realtime and ordinary Redis use.
      const replies = await redis
        .pipeline()
        .eval(
          reserve,
          3,
          attempts,
          metered,
          `${key}:cooldown`,
          workload,
          member,
          tokens,
          limits.requestsPerMinute,
          limits.requestsPerDay,
          limits.tokensPerMinute,
          limits.tokensPerDay,
          Math.floor((limits.requestsPerDay * pool.requests) / freeGroqLimits.requestsPerDay),
          Math.floor((limits.tokensPerDay * pool.tokenPercent) / 100),
          pool.spacingMs,
        )
        .call('WAITAOF', 1, 0, 1_500)
        .exec();
      const [admission, persisted] = replies ?? [];
      if (admission?.[0] || persisted?.[0]) throw new Error('Free quota storage unavailable');
      if (admission?.[1] === 1 && Array.isArray(persisted?.[1]) && persisted[1][0] === 1)
        return member;
      return undefined;
    },
    async reconcile(member: string, tokens: number) {
      await redis.eval(reconcile, 2, attempts, metered, member, tokens);
    },
    cooldown(seconds: number) {
      return holdEditorialRequests(redis, key, seconds);
    },
  };
}

export function guardFreeGroqProvider(
  provider: AIProvider,
  admission: ReturnType<typeof createFreeGroqAdmission>,
  logger: Logger,
  onAttempt: (attempt: AIAttempt) => Promise<void>,
): AIProvider {
  if (provider.name !== 'groq' || provider.model !== verifiedGroqModel)
    throw new Error('Free mode requires the verified Groq model');
  return {
    ...provider,
    async generate(request, signal, recordUsage) {
      const workload = workloadByTask.get(request.name);
      if (!workload || signal.aborted) throw new AIProviderError('budget');
      // One token per UTF-8 byte, plus room for provider framing and capped completion.
      const reservation = Buffer.byteLength(JSON.stringify(request)) + 512 + groqCompletionLimit;
      const member = await admission.reserve(workload, reservation).catch(() => {
        logger.warn({ task: request.name }, 'Groq Free quota storage unavailable');
        return undefined;
      });
      if (!member || signal.aborted) throw new AIProviderError('budget');

      const attempt: AIAttempt = { provider, task: request.name };
      try {
        return await provider.generate(request, signal, (usage) => {
          attempt.usage = usage;
          recordUsage?.(usage);
        });
      } catch (error) {
        attempt.reason =
          error instanceof AIProviderError
            ? error.reason
            : signal.aborted
              ? 'timeout'
              : 'provider_failure';
        if (error instanceof AIProviderError && error.retryAfterSeconds !== undefined)
          attempt.retryAfterSeconds = error.retryAfterSeconds;
        throw error;
      } finally {
        const used = attempt.usage && attempt.usage.inputTokens + attempt.usage.outputTokens;
        if (used !== undefined && used > reservation)
          logger.error(
            { task: request.name, reservation, used },
            'Groq Free token reservation exceeded',
          );
        const wait =
          used !== undefined && used > reservation
            ? 86_400
            : attempt.reason === 'rate_limit'
              ? (attempt.retryAfterSeconds ?? 60)
              : 0;
        await Promise.all([
          used !== undefined ? admission.reconcile(member, used) : undefined,
          wait ? admission.cooldown(wait) : undefined,
          onAttempt(attempt),
        ]).catch(() => logger.warn({ task: request.name }, 'Groq Free quota reporting failed'));
      }
    },
  };
}
