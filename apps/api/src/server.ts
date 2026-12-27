import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createApp } from './app.js';
import { reserveAIRequest } from './ai/admission.js';
import { createFreeGroqAdmission, guardFreeGroqProvider } from './ai/free-groq.js';
import { createAIProvider } from './ai/provider.js';
import { createAIRunner } from './ai/runtime.js';
import { recordEditorialUsage } from './ai/usage.js';
import { createAuthRouter } from './auth/router.js';
import { createModerationProvider, createModerationService } from './chat/moderation.js';
import { createMatchesRouter } from './matches/router.js';
import { createDatabase } from './platform/database.js';
import { readEnvironment, readFreeGroqBudget } from './platform/env.js';
import { createLogger } from './platform/logger.js';
import { createPostgresCheck, createReadinessCheck } from './platform/readiness.js';
import { closeRedisConnection, createRedisConnection } from './platform/redis.js';
import { installShutdown } from './platform/shutdown.js';
import { attachScoreGateway } from './realtime/gateway.js';
import { readPushConfiguration } from './push/config.js';

async function start(): Promise<void> {
  const env = readEnvironment();
  const budget = env.AI_GROQ_FREE_MODE ? readFreeGroqBudget() : undefined;
  const logger = createLogger('krikbuzz-api', env.LOG_LEVEL);
  const db = createDatabase(env.DATABASE_URL);
  const redis = createRedisConnection(env.REDIS_URL, 'api', logger);
  const subscriber = createRedisConnection(env.REDIS_URL, 'subscriber', logger);
  const signingSecret = env.JWT_SECRET ?? randomBytes(32).toString('base64url');
  const configuredModel = createAIProvider(env);
  const quota =
    budget && configuredModel ? createRedisConnection(env.REDIS_URL, 'quota', logger) : undefined;
  const model =
    quota && configuredModel
      ? guardFreeGroqProvider(
          configuredModel,
          createFreeGroqAdmission(quota, env.REALTIME_CHANNEL_PREFIX, budget),
          logger,
          (attempt) => recordEditorialUsage(db, attempt, undefined, undefined),
        )
      : configuredModel;
  void quota?.connect().catch(() => undefined);
  const provider = createModerationProvider(model);
  const run = createAIRunner(
    model,
    logger,
    env.AI_TIMEOUT_MS,
    env.AI_ASK_CONCURRENCY,
    quota
      ? async () => true
      : async () =>
          (
            await reserveAIRequest(
              redis,
              `${env.REALTIME_CHANNEL_PREFIX}:ai:ask`,
              env.AI_ASK_REQUESTS_PER_MINUTE,
            )
          ).allowed,
  );
  const moderate = createModerationService(
    provider,
    logger,
    env.CHAT_MODERATION_TIMEOUT_MS,
    env.CHAT_MODERATION_CONCURRENCY,
    quota
      ? async () => true
      : async () =>
          (
            await reserveAIRequest(
              redis,
              `${env.REALTIME_CHANNEL_PREFIX}:ai:moderation`,
              env.CHAT_MODERATION_REQUESTS_PER_MINUTE,
            )
          ).allowed,
  );
  logger.info({ provider: provider?.name ?? 'unconfigured' }, 'Chat moderation configuration');
  let shuttingDown = false;
  const queryPostgres = () => db.$queryRaw`SELECT 1`;

  const app = createApp({
    logger,
    corsOrigins: env.CORS_ORIGINS,
    trustedProxies: env.TRUSTED_PROXY_ADDRESSES,
    checkReadiness: createReadinessCheck(queryPostgres, () => redis.ping()),
    checkPostgres: createPostgresCheck(queryPostgres),
    isShuttingDown: () => shuttingDown,
    authRouter: await createAuthRouter(db, redis, signingSecret),
    matchesRouter: createMatchesRouter(
      db,
      signingSecret,
      {
        redis,
        prefix: env.REALTIME_CHANNEL_PREFIX,
        logger,
        moderate,
      },
      { redis, prefix: env.REALTIME_CHANNEL_PREFIX, run },
      readPushConfiguration(logger),
      env.SIMULATION_INTERVAL_MS,
    ),
  });
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, app);
  const gateway = attachScoreGateway(server, {
    database: db,
    subscriber,
    prefix: env.REALTIME_CHANNEL_PREFIX,
    logger,
    origins: env.CORS_ORIGINS,
  });
  void subscriber.connect().catch(() => undefined);

  async function closeDependencies(): Promise<void> {
    const results = await Promise.allSettled([
      db.$disconnect(),
      closeRedisConnection(redis),
      closeRedisConnection(subscriber),
      quota && closeRedisConnection(quota),
    ]);
    if (results.some((result) => result.status === 'rejected')) {
      throw new Error('A dependency did not shut down cleanly');
    }
  }

  installShutdown(logger, async () => {
    shuttingDown = true;
    try {
      await Promise.all([
        gateway.close(),
        new Promise<void>((resolve, reject) => {
          server.close((error) => (error ? reject(error) : resolve()));
        }),
      ]);
    } finally {
      await closeDependencies();
    }
  });

  server.on('error', (error: NodeJS.ErrnoException) => {
    logger.error({ code: error.code }, 'Could not listen for HTTP requests');
    process.exitCode = 1;
    void gateway
      .close()
      .then(closeDependencies, closeDependencies)
      .catch(() => logger.error('Could not close API dependencies'));
  });
  server.listen(env.PORT, env.HOST, () => logger.info({ port: env.PORT }, 'API listening'));
}

void start().catch((error: unknown) => {
  const message =
    error instanceof Error && error.message.startsWith('Invalid or missing environment variables:')
      ? error.message
      : 'API startup failed';
  createLogger('krikbuzz-api').fatal(message);
  process.exitCode = 1;
});
