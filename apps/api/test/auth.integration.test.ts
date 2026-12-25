import { randomBytes, randomUUID } from 'node:crypto';
import { authResponseSchema } from '@krikbuzz/shared';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createApp } from '../src/app.js';
import { createAuthRouter } from '../src/auth/router.js';
import { createMatchesRouter } from '../src/matches/router.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { closeRedisConnection, createRedisConnection } from '../src/platform/redis.js';

function testUrl(name: 'TEST_DATABASE_URL' | 'TEST_REDIS_URL'): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required for the authentication integration suite`);
  return value;
}

const database = createDatabase(testUrl('TEST_DATABASE_URL'));
const logger = createLogger('auth-test', 'silent');
const redis = createRedisConnection(testUrl('TEST_REDIS_URL'), 'api', logger);
const secret = randomBytes(32).toString('base64url');
const prefix = `auth-test-${randomUUID()}`;
const password = 'A match day test passphrase';
const invalidCredentials = {
  error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
};
const endpoint = `/api/matches/${prefix}/simulate`;
let app: ReturnType<typeof createApp>;

function sample(name: string) {
  return { name, email: `${prefix}-${name.toLowerCase()}@example.com`, password };
}

async function signup(name: string) {
  const response = await request(app).post('/api/auth/signup').send(sample(name)).expect(201);
  return authResponseSchema.parse(response.body);
}

beforeAll(async () => {
  app = createApp({
    logger,
    corsOrigins: [],
    checkReadiness: async () => ({ postgres: 'ok', redis: 'ok' }),
    authRouter: await createAuthRouter(database, redis, secret, prefix),
    matchesRouter: createMatchesRouter(database, secret),
  });
});

afterAll(async () => {
  try {
    await database.user.deleteMany({ where: { email: { startsWith: `${prefix}-` } } });
  } finally {
    await Promise.all([database.$disconnect(), closeRedisConnection(redis)]);
  }
});

test('signs up and logs in with normalized email and a bcrypt digest kept out of responses', async () => {
  const { email, name } = sample('Batter');
  const response = await request(app)
    .post('/api/auth/signup')
    .send({ email: ` ${email.toUpperCase()} `, name, password })
    .expect(201)
    .expect('Cache-Control', 'no-store');
  const signedUp = authResponseSchema.parse(response.body);
  expect(signedUp.user).toEqual({ id: expect.any(String), email, name, role: 'fan' });

  const stored = await database.user.findUniqueOrThrow({ where: { email } });
  expect(stored.passwordHash).toMatch(/^\$2[aby]\$12\$/);
  expect(await bcrypt.compare(password, stored.passwordHash)).toBe(true);

  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: email.toUpperCase(), password })
    .expect(200)
    .expect('Cache-Control', 'no-store');
  expect(authResponseSchema.parse(login.body).user).toEqual(signedUp.user);
});

test('rejects case-insensitive duplicate emails even across concurrent signups', async () => {
  const input = sample('Duplicate');
  const attempts = await Promise.all([
    request(app).post('/api/auth/signup').send(input),
    request(app)
      .post('/api/auth/signup')
      .send({ ...input, email: input.email.toUpperCase() }),
  ]);
  expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
  expect(await database.user.count({ where: { email: input.email } })).toBe(1);
});

test('validates signup passwords and returns the same error for a wrong password or unknown email', async () => {
  const input = sample('Password');
  for (const password of ['short', 'あ'.repeat(25)]) {
    await request(app)
      .post('/api/auth/signup')
      .send({ ...input, password })
      .expect(400);
  }
  await signup('Password');
  for (const email of [input.email, sample('Unknown').email]) {
    await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'incorrect passphrase' })
      .expect(401, invalidCredentials);
  }
});

test('rejects unauthenticated, invalidly signed, expired and no-expiry tokens', async () => {
  await request(app).post(endpoint).expect(401).expect('WWW-Authenticate', 'Bearer');
  const { user } = await signup('Tokens');
  const options = { subject: user.id, issuer: 'krikbuzz-live', audience: 'krikbuzz-api' };
  const invalidTokens = [
    'not-a-jwt',
    jwt.sign({}, randomBytes(32), { ...options, expiresIn: '1h' }),
    jwt.sign({}, secret, { ...options, expiresIn: -5 }),
    jwt.sign({}, secret, options),
    jwt.sign({}, secret, { ...options, algorithm: 'HS384', expiresIn: '1h' }),
  ];
  for (const token of invalidTokens) {
    await request(app).post(endpoint).set('Authorization', `Bearer ${token}`).expect(401);
  }
});

test('rejects public role escalation and allows only current administrators to reach the handler', async () => {
  const input = sample('Escalation');
  await request(app)
    .post('/api/auth/signup')
    .send({ ...input, role: 'admin' })
    .expect(400);
  expect(await database.user.count({ where: { email: input.email } })).toBe(0);

  const { token, user } = await signup('Escalation');
  await request(app)
    .post(endpoint)
    .set('Authorization', `Bearer ${token}`)
    .send({ role: 'admin' })
    .expect(403);

  const tokenWithRoleClaim = jwt.sign({ role: 'admin' }, secret, {
    subject: user.id,
    issuer: 'krikbuzz-live',
    audience: 'krikbuzz-api',
    expiresIn: '1h',
  });
  await request(app)
    .post(endpoint)
    .set('Authorization', `Bearer ${tokenWithRoleClaim}`)
    .expect(403);

  await database.user.update({ where: { id: user.id }, data: { role: 'admin' } });
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: user.email, password })
    .expect(200);
  const admin = authResponseSchema.parse(login.body);
  expect(admin.user.role).toBe('admin');
  await request(app)
    .post(endpoint)
    .set('Authorization', `Bearer ${admin.token}`)
    .expect(404, {
      error: { code: 'MATCH_NOT_FOUND', message: 'Match not found.' },
    });
  await database.user.update({ where: { id: user.id }, data: { role: 'fan' } });
  await request(app).post(endpoint).set('Authorization', `Bearer ${admin.token}`).expect(403);
});

test('limits repeated authentication attempts in Redis using the normalized email', async () => {
  const { email } = sample('Throttled');
  for (let i = 0; i < 10; i++) {
    await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'incorrect passphrase' })
      .expect(401);
  }
  const limited = await request(app)
    .post('/api/auth/login')
    .send({ email: ` ${email.toUpperCase()} `, password: 'incorrect passphrase' })
    .expect(429);
  expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
});
