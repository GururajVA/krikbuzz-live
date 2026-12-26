import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { type HealthResponse } from '@krikbuzz/shared';
import cors from 'cors';
import express, { type Router } from 'express';
import type { Logger } from 'pino';
import { ApiError, createErrorHandler } from './http/errors.js';
import type { CheckPostgres, CheckReadiness } from './platform/readiness.js';

type AppOptions = {
  logger: Logger;
  corsOrigins: readonly string[];
  trustedProxies?: string[];
  checkReadiness: CheckReadiness;
  checkPostgres?: CheckPostgres;
  isShuttingDown?: () => boolean;
  authRouter?: Router;
  matchesRouter?: Router;
};

export function createApp({
  logger,
  corsOrigins,
  trustedProxies = [],
  checkReadiness,
  checkPostgres = async () => (await checkReadiness()).postgres,
  isShuttingDown,
  authRouter,
  matchesRouter,
}: AppOptions) {
  const app = express();
  const allowedOrigins = new Set(corsOrigins);
  app.disable('x-powered-by');
  if (trustedProxies.length) app.set('trust proxy', trustedProxies);

  app.use((request, response, next) => {
    const requestId = randomUUID();
    const started = performance.now();
    response.setHeader('X-Request-Id', requestId);
    const log = (outcome: 'finished' | 'aborted') => {
      const route: unknown = request.route?.path;
      logger.info(
        {
          requestId,
          method: request.method,
          route: typeof route === 'string' ? route : undefined,
          statusCode: outcome === 'finished' ? response.statusCode : undefined,
          elapsedMs: Math.round(performance.now() - started),
          outcome,
        },
        'HTTP request',
      );
    };
    response.once('finish', () => log('finished'));
    response.once('close', () => {
      if (!response.writableFinished) log('aborted');
    });
    next();
  });

  app.use(
    cors({
      origin(origin, callback) {
        callback(null, origin !== undefined && allowedOrigins.has(origin));
      },
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      exposedHeaders: ['X-Request-Id', 'Retry-After'],
    }),
  );
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (_request, response) => {
    const body: HealthResponse = { status: 'ok' };
    response.setHeader('Cache-Control', 'no-store');
    response.status(200).json(body);
  });

  app.get('/api/readiness', async (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (isShuttingDown?.()) {
      response.status(503).json({ status: 'not_ready' });
      return;
    }
    const dependencies = await checkReadiness();
    const ready = dependencies.postgres === 'ok' && dependencies.redis === 'ok';
    response
      .status(ready ? 200 : 503)
      .json({ status: ready ? 'ready' : 'not_ready', dependencies });
  });

  app.get('/api/score-readiness', async (_request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    const ready = !isShuttingDown?.() && (await checkPostgres()) === 'ok';
    response.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready' });
  });

  if (authRouter) app.use('/api', authRouter);
  if (matchesRouter) app.use('/api', matchesRouter);

  app.use((_request, _response, next) => {
    next(new ApiError(404, 'NOT_FOUND', 'Endpoint not found'));
  });
  app.use(createErrorHandler(logger));
  return app;
}
