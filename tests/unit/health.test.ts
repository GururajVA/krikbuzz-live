import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../apps/api/src/app.js';
import { createLogger } from '../../apps/api/src/platform/logger.js';

const corsOrigins = ['http://localhost:3000'];
const logger = createLogger('test', 'silent');

describe('API foundation', () => {
  it('returns the exact liveness response without checking dependencies', async () => {
    const checkReadiness = vi.fn().mockRejectedValue(new Error('dependencies down'));
    const app = createApp({ logger, corsOrigins, checkReadiness });

    await request(app)
      .get('/api/health')
      .expect(200)
      .expect('Content-Type', /application\/json/)
      .expect('{"status":"ok"}');
    expect(checkReadiness).not.toHaveBeenCalled();
  });

  it('reports dependency failures separately from liveness', async () => {
    const checkReadiness = vi.fn().mockResolvedValue({ postgres: 'unavailable', redis: 'ok' });
    const app = createApp({ logger, corsOrigins, checkReadiness });

    await request(app)
      .get('/api/readiness')
      .expect(503, {
        status: 'not_ready',
        dependencies: { postgres: 'unavailable', redis: 'ok' },
      });
  });

  it('keeps score routing eligible when only Redis is unavailable and withdraws during shutdown', async () => {
    const checkReadiness = vi.fn().mockResolvedValue({ postgres: 'ok', redis: 'unavailable' });
    const checkPostgres = vi.fn().mockResolvedValue('ok');
    let shuttingDown = false;
    const app = createApp({
      logger,
      corsOrigins,
      checkReadiness,
      checkPostgres,
      isShuttingDown: () => shuttingDown,
    });
    await request(app).get('/api/score-readiness').expect(200, { status: 'ready' });
    expect(checkReadiness).not.toHaveBeenCalled();
    await request(app).get('/api/readiness').expect(503);
    shuttingDown = true;
    await request(app).get('/api/score-readiness').expect(503, { status: 'not_ready' });
    expect(checkPostgres).toHaveBeenCalledTimes(1);
  });

  it('reflects only allowlisted origins and retains the exact health response', async () => {
    const app = createApp({ logger, corsOrigins, checkReadiness: vi.fn() });
    await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:3000')
      .expect('Access-Control-Allow-Origin', 'http://localhost:3000')
      .expect(200, { status: 'ok' });
    const rejected = await request(app)
      .get('/api/health')
      .set('Origin', 'https://unlisted.example')
      .expect(200, { status: 'ok' });
    expect(rejected.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('maps malformed input and unknown routes to centralized public errors', async () => {
    const app = createApp({ logger, corsOrigins, checkReadiness: vi.fn() });

    await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('not json')
      .expect(400, {
        error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON' },
      });
    await request(app)
      .get('/api/missing')
      .expect(404, { error: { code: 'NOT_FOUND', message: 'Endpoint not found' } });
    await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json; charset=ascii')
      .send('{"test":true}')
      .expect(415, {
        error: { code: 'UNSUPPORTED_ENCODING', message: 'Request body encoding is not supported' },
      });
  });

  it('does not expose internal dependency error details', async () => {
    const checkReadiness = vi.fn().mockRejectedValue(new Error('secret connection information'));
    const app = createApp({ logger, corsOrigins, checkReadiness });

    await request(app)
      .get('/api/readiness')
      .expect(500, { error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' } });
  });
});
