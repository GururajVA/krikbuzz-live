import { isIP } from 'node:net';
import { z } from 'zod';
import { freeGroqLimits } from '../ai/free-groq.js';
import { verifiedGroqModel } from '../ai/provider.js';

function hasProtocol(value: string, protocols: readonly string[]): boolean {
  try {
    const url = new URL(value);
    return url.hostname.length > 0 && protocols.includes(url.protocol);
  } catch {
    return false;
  }
}

function allowedOrigin(value: string, production: boolean): boolean {
  try {
    const url = new URL(value);
    return (
      url.origin === value &&
      (url.protocol === 'https:' || (!production && url.protocol === 'http:'))
    );
  } catch {
    return false;
  }
}

const positiveInteger = (minimum: number, maximum: number, fallback: number) =>
  z
    .string()
    .regex(/^\d+$/)
    .transform(Number)
    .pipe(z.number().int().min(minimum).max(maximum))
    .default(fallback);

const nodeEnvironment = z.enum(['development', 'test', 'production']).default('production');
const redisUrl = z.string().refine((value) => hasProtocol(value, ['redis:', 'rediss:']));
const databaseUrl = z.string().refine((value) => hasProtocol(value, ['postgres:', 'postgresql:']));
const realtimePrefix = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/)
  .default('krikbuzz');
const logLevel = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .default('info');
const optionalSetting = <T>(schema: z.ZodType<T>) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    schema.optional(),
  );

const trustedProxies = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
  )
  .refine((entries) =>
    entries.every((entry) => {
      const [address, prefix, rest] = entry.split('/');
      const family = isIP(address ?? '');
      if (!family || rest !== undefined || address === '0.0.0.0' || address === '::') return false;
      return (
        prefix === undefined ||
        (/^[1-9]\d*$/.test(prefix) && Number(prefix) <= (family === 4 ? 32 : 128))
      );
    }),
  );

const aiSettings = {
  AI_PROVIDER: optionalSetting(z.enum(['gemini', 'groq'])),
  GEMINI_MODEL: optionalSetting(z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/)),
  GEMINI_API_KEY: optionalSetting(z.string().max(1024)),
  GROQ_MODEL: optionalSetting(z.string().regex(/^[a-zA-Z0-9._/-]{1,100}$/)),
  GROQ_API_KEY: optionalSetting(z.string().max(1024)),
  AI_TIMEOUT_MS: positiveInteger(250, 10_000, 5_000),
};
const providerSchema = z.object(aiSettings);
const freeGroqMode = z
  .enum(['false', 'true'])
  .default('false')
  .transform((value) => value === 'true');
const simulationInterval = positiveInteger(2_000, 2_800, 2_000);

function validateFreeGroqMode(
  env: {
    AI_GROQ_FREE_MODE: boolean;
    AI_PROVIDER?: string | undefined;
    AI_FALLBACK_PROVIDER?: string | undefined;
    GROQ_MODEL?: string | undefined;
  },
  context: z.RefinementCtx,
) {
  if (!env.AI_GROQ_FREE_MODE) return;
  if (env.AI_PROVIDER && env.AI_PROVIDER !== 'groq')
    context.addIssue({
      code: 'custom',
      path: ['AI_PROVIDER'],
      message: 'Select Groq in Free mode',
    });
  if (env.AI_FALLBACK_PROVIDER)
    context.addIssue({
      code: 'custom',
      path: ['AI_FALLBACK_PROVIDER'],
      message: 'Leave the secondary provider unset in Free mode',
    });
  if (env.GROQ_MODEL && env.GROQ_MODEL !== verifiedGroqModel)
    context.addIssue({
      code: 'custom',
      path: ['GROQ_MODEL'],
      message: 'Select the verified Groq model in Free mode',
    });
}

const freeGroqBudgetSchema = z.object({
  AI_GROQ_FREE_REQUESTS_PER_MINUTE: positiveInteger(
    1,
    freeGroqLimits.requestsPerMinute,
    freeGroqLimits.requestsPerMinute,
  ),
  AI_GROQ_FREE_REQUESTS_PER_DAY: positiveInteger(
    1,
    freeGroqLimits.requestsPerDay,
    freeGroqLimits.requestsPerDay,
  ),
  AI_GROQ_FREE_TOKENS_PER_MINUTE: positiveInteger(
    1,
    freeGroqLimits.tokensPerMinute,
    freeGroqLimits.tokensPerMinute,
  ),
  AI_GROQ_FREE_TOKENS_PER_DAY: positiveInteger(
    1,
    freeGroqLimits.tokensPerDay,
    freeGroqLimits.tokensPerDay,
  ),
});

const optionalPrice = optionalSetting(
  z
    .string()
    .regex(/^\d{1,4}(\.\d{1,3})?$/)
    .transform(Number),
);

const apiSchema = z
  .object({
    NODE_ENV: nodeEnvironment,
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: positiveInteger(1, 65_535, 4000),
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    REALTIME_CHANNEL_PREFIX: realtimePrefix,
    JWT_SECRET: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.string().min(32).optional(),
    ),
    CORS_ORIGINS: z
      .string()
      .optional()
      .transform((value) =>
        value
          ?.split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    LOG_LEVEL: logLevel,
    TRUSTED_PROXY_ADDRESSES: trustedProxies,
    ...aiSettings,
    AI_GROQ_FREE_MODE: freeGroqMode,
    SIMULATION_INTERVAL_MS: simulationInterval,
    AI_ASK_CONCURRENCY: positiveInteger(1, 32, 6),
    AI_ASK_REQUESTS_PER_MINUTE: positiveInteger(1, 300, 30),
    CHAT_MODERATION_TIMEOUT_MS: positiveInteger(250, 10_000, 5_000),
    CHAT_MODERATION_CONCURRENCY: positiveInteger(1, 64, 12),
    CHAT_MODERATION_REQUESTS_PER_MINUTE: positiveInteger(1, 600, 60),
  })
  .superRefine((env, context) => {
    validateFreeGroqMode(env, context);
    const production = env.NODE_ENV === 'production';
    if (production && !env.JWT_SECRET) {
      context.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Required in production' });
    }
    if (env.CORS_ORIGINS?.some((origin) => !allowedOrigin(origin, production))) {
      context.addIssue({ code: 'custom', path: ['CORS_ORIGINS'], message: 'Invalid origin' });
    }
  })
  .transform((env) => ({
    ...env,
    CORS_ORIGINS:
      env.CORS_ORIGINS ??
      (env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://127.0.0.1:3000']),
  }));

const workerSchema = z
  .object({
    NODE_ENV: nodeEnvironment,
    REDIS_URL: redisUrl,
    LOG_LEVEL: logLevel,
    QUEUE_PREFIX: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,64}$/)
      .default('krikbuzz'),
    WORKER_CONCURRENCY: positiveInteger(1, 64, 2),
    DATABASE_URL: databaseUrl,
    REALTIME_CHANNEL_PREFIX: realtimePrefix,
    ...aiSettings,
    AI_GROQ_FREE_MODE: freeGroqMode,
    AI_JOB_CONCURRENCY: positiveInteger(1, 16, 4),
    AI_JOB_REQUESTS_PER_MINUTE: positiveInteger(1, 300, 60),
    AI_JOB_REQUESTS_PER_DAY: positiveInteger(1, 1_000_000, 15_000),
    AI_COMMENTARY_BATCH_SIZE: positiveInteger(1, 12, 6),
    AI_COMMENTARY_BATCH_WAIT_MS: positiveInteger(0, 30_000, 12_000),
    AI_FALLBACK_PROVIDER: optionalSetting(z.enum(['gemini', 'groq'])),
    AI_FALLBACK_REQUESTS_PER_MINUTE: positiveInteger(1, 300, 10),
    AI_FALLBACK_REQUESTS_PER_DAY: positiveInteger(1, 1_000_000, 100),
    AI_GEMINI_INPUT_USD_PER_MILLION: optionalPrice,
    AI_GEMINI_OUTPUT_USD_PER_MILLION: optionalPrice,
    AI_GROQ_INPUT_USD_PER_MILLION: optionalPrice,
    AI_GROQ_OUTPUT_USD_PER_MILLION: optionalPrice,
  })
  .superRefine(validateFreeGroqMode);

function parseEnvironment<T>(schema: z.ZodType<T>, input: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid or missing environment variables: ${keys.join(', ')}`);
  }
  return result.data;
}

export function readEnvironment(input: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(apiSchema, input);
}

export function readWorkerEnvironment(input: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(workerSchema, input);
}

export function readFreeGroqBudget(input: NodeJS.ProcessEnv = process.env) {
  const budget = parseEnvironment(freeGroqBudgetSchema, input);
  return {
    requestsPerMinute: budget.AI_GROQ_FREE_REQUESTS_PER_MINUTE,
    requestsPerDay: budget.AI_GROQ_FREE_REQUESTS_PER_DAY,
    tokensPerMinute: budget.AI_GROQ_FREE_TOKENS_PER_MINUTE,
    tokensPerDay: budget.AI_GROQ_FREE_TOKENS_PER_DAY,
  };
}

export function readProviderEnvironment(input: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(providerSchema, input);
}

export function readSimulatorEnvironment(input: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(
    z.object({
      DATABASE_URL: databaseUrl,
      LOG_LEVEL: logLevel,
      SIMULATION_INTERVAL_MS: simulationInterval,
    }),
    input,
  );
}

export function readRelayEnvironment(input: NodeJS.ProcessEnv = process.env) {
  return parseEnvironment(
    z.object({
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      LOG_LEVEL: logLevel,
      REALTIME_CHANNEL_PREFIX: realtimePrefix,
    }),
    input,
  );
}
