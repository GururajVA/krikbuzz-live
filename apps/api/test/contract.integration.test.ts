import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { afterAll, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createDatabase } from '../src/platform/database.js';
import {
  createTestMatch,
  matchSocketUrl,
  startTestService,
  testServices,
} from '../test-support/realtime.js';

const config = testServices();
const database = createDatabase(config.databaseUrl);
afterAll(async () => database.$disconnect());

test('serves the required HTTP bodies, roles and raw WebSocket frames to an external client', async () => {
  const match = await createTestMatch(database);
  const service = await startTestService('server', {
    ...config,
    prefix: `contract-${randomUUID()}`,
  });
  const email = `contract-${randomUUID()}@example.test`;
  const password = 'A dedicated wire contract test password';
  const endpoint = `/api/matches/${match.publicId}`;
  const base = `http://127.0.0.1:${service.port}`;
  const get = (path: string) => fetch(base + path);
  const post = (path: string, body?: object, token?: string) =>
    fetch(base + path, {
      method: 'POST',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  let socket: WebSocket | undefined;
  try {
    const health = await get('/api/health');
    expect(health.status).toBe(200);
    expect(await health.text()).toBe('{"status":"ok"}');
    expect((await post('/api/health')).status).toBe(404);
    expect((await get('/api/auth/signup')).status).toBe(404);
    expect((await get('/api/auth/login')).status).toBe(404);
    const signup = await post('/api/auth/signup', { email, password, name: 'Wire tester' });
    expect(signup.status).toBe(201);
    const signedUp = (await signup.json()) as { token: string; user: { id: string } };
    expect(signedUp).toEqual({
      token: expect.any(String),
      user: {
        id: expect.any(String),
        email,
        name: 'Wire tester',
        role: 'fan',
      },
    });
    const login = await post('/api/auth/login', { email: email.toUpperCase(), password });
    expect(login.status).toBe(200);
    const session = (await login.json()) as typeof signedUp;
    expect(session).toEqual({ token: expect.any(String), user: signedUp.user });
    const feed = await get('/api/matches');
    expect(feed.status).toBe(200);
    expect(await feed.json()).toEqual({
      matches: expect.arrayContaining([
        expect.objectContaining({ id: 'demo' }),
        expect.objectContaining({ id: match.publicId, latestBall: null }),
      ]),
    });

    const prediction = { innings: 1, over: 1, bucket: '6-10' };
    expect((await post(`${endpoint}/predictions`, prediction)).status).toBe(401);
    const pick = await post(`${endpoint}/predictions`, prediction, session.token);
    expect(pick.status).toBe(201);
    expect(await pick.json()).toEqual({
      prediction: {
        id: expect.any(String),
        bucket: '6-10',
        points: null,
        window: { id: expect.any(String), cycle: 1, innings: 1, over: 1, status: 'open' },
      },
    });
    const standings = await get(`${endpoint}/leaderboard`);
    expect(standings.status).toBe(200);
    expect(await standings.json()).toEqual({ cycle: 1, leaderboard: [] });
    expect((await post(`${endpoint}/chat`, { text: 'Good over' })).status).toBe(401);
    expect((await post(`${endpoint}/chat`, { message: 'Good over' }, session.token)).status).toBe(
      400,
    );
    const unconfigured = await post(`${endpoint}/chat`, { text: 'Good over' }, session.token);
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toMatchObject({
      error: { code: 'CHAT_MODERATION_UNAVAILABLE' },
    });
    expect((await get(`${endpoint}/ask`)).status).toBe(404);
    expect((await post(`${endpoint}/ask`, { text: 'Who is the top scorer?' })).status).toBe(400);
    expect((await post(`${endpoint}/simulate`)).status).toBe(401);
    expect((await post(`${endpoint}/simulate`, undefined, session.token)).status).toBe(403);
    await database.user.update({ where: { id: session.user.id }, data: { role: 'admin' } });

    socket = new WebSocket(matchSocketUrl(service.port, match.publicId, 0));
    const firstMessage = once(socket, 'message', { signal: AbortSignal.timeout(8_000) });
    await once(socket, 'open');
    const simulate = await post(`${endpoint}/simulate`, undefined, session.token);
    expect(simulate.status).toBe(200);
    const committed = (await simulate.json()) as { ball: { seq: number } };
    expect(committed).toEqual({
      ball: expect.objectContaining({ seq: 1 }),
      nextDeliveryAt: expect.any(String),
    });
    const [frame, isBinary] = await firstMessage;
    expect(isBinary).toBe(false);
    expect(JSON.parse(frame.toString())).toEqual({ type: 'ball', ...committed.ball });
    const history = await get(`${endpoint}/balls?since=0`);
    expect(history.status).toBe(200);
    expect(await history.json()).toEqual({ balls: [committed.ball] });
    const current = await get(`${endpoint}/balls?since=1`);
    expect(await current.json()).toEqual({ balls: [] });
    expect((await get(`${endpoint}/balls?since=0&since=1`)).status).toBe(400);
    const ask = await post(`${endpoint}/ask`, { question: 'Who is the top scorer?' });
    expect(ask.status).toBe(200);
    expect(await ask.json()).toEqual({ answer: expect.any(String) });
    for (const path of ['/api/matches', `${endpoint}/balls`, `${endpoint}/leaderboard`])
      expect((await post(path)).status).toBe(404);
  } finally {
    socket?.terminate();
    await service.stop();
    await match.remove();
    await database.user.deleteMany({ where: { email } });
  }
}, 30_000);
