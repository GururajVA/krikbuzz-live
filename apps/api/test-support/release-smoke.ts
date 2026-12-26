import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import {
  askMatchResponseSchema,
  authResponseSchema,
  ballHistoryResponseSchema,
  chatResponseSchema,
  leaderboardResponseSchema,
  matchesResponseSchema,
  predictionResponseSchema,
  predictionWindowsResponseSchema,
  type BallEvent,
} from '@krikbuzz/shared';
import WebSocket from 'ws';
import { until } from './realtime.js';

const match = '/api/matches/demo';
const { values } = parseArgs({
  options: {
    origin: { type: 'string', default: process.env.VERIFY_ORIGIN ?? '' },
    smoke: { type: 'boolean', default: false },
    'expect-chat-unavailable': { type: 'boolean', default: false },
    'same-host-load': { type: 'boolean', default: false },
    clients: { type: 'string', default: '50' },
    balls: { type: 'string', default: '30' },
  },
});

const origin = URL.parse(values.origin);
if (!origin || origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`)
  throw new Error('Set VERIFY_ORIGIN or --origin to the exact deployed HTTPS origin.');

function getOrigin(): URL {
  assert.ok(origin);
  return origin;
}

async function request(path: string, status: number, options?: RequestInit) {
  const response = await fetch(new URL(path, getOrigin()), {
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
    ...options,
  });
  assert.equal(response.status, status, `${options?.method ?? 'GET'} ${path}`);
  return response;
}

function post(input?: object, token?: string, headers?: Record<string, string>): RequestInit {
  return {
    method: 'POST',
    headers: {
      ...(input ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(input ? { body: JSON.stringify(input) } : {}),
  };
}

async function head() {
  const response = matchesResponseSchema.parse(await (await request('/api/matches', 200)).json());
  const demo = response.matches.find(({ id }) => id === 'demo');
  assert.ok(demo?.latestBall, 'The public demo has no committed deliveries.');
  return demo.latestBall;
}

async function history(since: number) {
  return ballHistoryResponseSchema.parse(
    await (await request(`${match}/balls?since=${since}`, 200)).json(),
  ).balls;
}

function subscribe(since: number, now = Date.now) {
  const url = new URL(`/ws?matchId=demo&since=${since}`, getOrigin());
  url.protocol = 'wss:';
  const socket = new WebSocket(url, { handshakeTimeout: 8_000, origin: getOrigin().origin });
  const ready = once(socket, 'open', { signal: AbortSignal.timeout(10_000) });
  const frames: { ball: BallEvent; receivedAt: number }[] = [];
  let malformed = 0;
  socket.on('error', () => undefined);
  socket.on('message', (raw, binary) => {
    const receivedAt = now();
    try {
      const { type, ...body } = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (type !== 'ball') return;
      if (binary) throw new Error('Unexpected binary ball');
      const [ball] = ballHistoryResponseSchema.parse({ balls: [body] }).balls;
      assert.ok(ball?.matchId === 'demo');
      frames.push({ ball, receivedAt });
    } catch {
      malformed++;
    }
  });
  return { socket, ready, frames, malformed: () => malformed };
}

async function checkReplay() {
  const before = await head();
  const resumed = subscribe(Math.max(0, before.seq - 2));
  try {
    await resumed.ready;
    await until(
      () => resumed.frames.some(({ ball }) => ball.seq > before.seq) || undefined,
      12_000,
    );
    const observed = resumed.frames.map(({ ball }) => ball.seq);
    const expected = (await history(Math.max(0, before.seq - 2)))
      .filter(({ seq }) => seq <= observed.at(-1)!)
      .map(({ seq }) => seq);
    assert.deepEqual(observed, expected);
    assert.equal(resumed.malformed(), 0);
  } finally {
    resumed.socket.terminate();
  }
}

async function checkPrediction(token: string) {
  const headers = { Authorization: `Bearer ${token}` };
  await until(async () => {
    const windows = predictionWindowsResponseSchema.parse(
      await (await request(`${match}/predictions`, 200, { headers })).json(),
    ).windows;
    const window = windows.find(({ status }) => status === 'open');
    if (!window) return undefined;
    const choice = { innings: window.innings, over: window.over, bucket: '6-10' };
    const response = await fetch(new URL(`${match}/predictions`, getOrigin()), {
      ...post(choice, token, { 'If-Match': `"${window.id}"` }),
      signal: AbortSignal.timeout(5_000),
      redirect: 'error',
    });
    if (response.status === 409) {
      const result = (await response.json()) as { error?: { code?: string } };
      if (['PREDICTION_LOCKED', 'STALE_PREDICTION_WINDOW'].includes(result.error?.code ?? ''))
        return undefined;
    }
    assert.equal(response.status, 201, 'POST /predictions');
    assert.equal(
      predictionResponseSchema.parse(await response.json()).prediction.window.id,
      window.id,
    );
    return true;
  }, 10_000);
}

async function checkEngagement() {
  const email = `release-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString('base64url');
  const signup = authResponseSchema.parse(
    await (
      await request('/api/auth/signup', 201, post({ email, password, name: 'Release check' }))
    ).json(),
  );
  assert.equal(signup.user.role, 'fan');
  const { token, user } = authResponseSchema.parse(
    await (await request('/api/auth/login', 200, post({ email, password }))).json(),
  );
  assert.equal(user.id, signup.user.id);
  await request(`${match}/simulate`, 401, post());
  await request(`${match}/simulate`, 403, post(undefined, token));
  await checkPrediction(token);
  leaderboardResponseSchema.parse(await (await request(`${match}/leaderboard`, 200)).json());
  askMatchResponseSchema.parse(
    await (
      await request(`${match}/ask`, 200, post({ question: 'What is the current score?' }, token))
    ).json(),
  );
  const chat = await request(
    `${match}/chat`,
    values['expect-chat-unavailable'] ? 503 : 201,
    post({ text: 'Release check: the score is coming through.' }, token),
  );
  if (values['expect-chat-unavailable']) {
    assert.equal(
      ((await chat.json()) as { error?: { code?: string } }).error?.code,
      'CHAT_MODERATION_UNAVAILABLE',
    );
  } else {
    chatResponseSchema.parse(await chat.json());
  }

  const adminEmail = process.env.VERIFY_ADMIN_EMAIL;
  const adminPassword = process.env.VERIFY_ADMIN_PASSWORD;
  assert.equal(Boolean(adminEmail), Boolean(adminPassword), 'Supply both admin inputs or neither.');
  if (adminEmail && adminPassword) {
    const admin = authResponseSchema.parse(
      await (
        await request('/api/auth/login', 200, post({ email: adminEmail, password: adminPassword }))
      ).json(),
    );
    assert.equal(admin.user.role, 'admin');
    const response = (await (
      await request(`${match}/simulate`, 200, post(undefined, admin.token))
    ).json()) as Record<string, unknown>;
    assert.deepEqual(Object.keys(response).sort(), ['ball', 'nextDeliveryAt']);
  }
  return Boolean(adminEmail);
}

function percentile(sorted: number[], share: number) {
  return sorted[Math.ceil(sorted.length * share) - 1] ?? null;
}

async function checkLoad() {
  const clients = Number(values.clients);
  const balls = Number(values.balls);
  assert.ok(Number.isSafeInteger(clients) && clients >= 1 && clients <= 256, 'Use 1–256 clients.');
  assert.ok(Number.isSafeInteger(balls) && balls >= 1 && balls <= 600, 'Use 1–600 balls.');
  const wallAnchor = Date.now();
  const monotonicAnchor = performance.now();
  const now = () => wallAnchor + performance.now() - monotonicAnchor;
  const margin = 20;
  const baseline = (await head()).seq;
  const connections: ReturnType<typeof subscribe>[] = [];
  try {
    for (let base = 0; base < clients; base += 20) {
      const batch = Array.from({ length: Math.min(clients - base, 20) }, () =>
        subscribe(baseline, now),
      );
      connections.push(...batch);
      await Promise.all(batch.map(({ ready }) => ready));
    }
    const start = (await head()).seq;
    const end = start + balls;
    const latency: number[] = [];
    let duplicate = 0;
    let outOfOrder = 0;
    let missed = 0;
    let invalid = 0;
    let disconnected = 0;
    let late = 0;
    await until(
      () =>
        connections.every(({ frames }) => frames.some(({ ball }) => ball.seq >= end)) || undefined,
      balls * 3_000 + 15_000,
    ).catch(() => undefined);
    const expected = (await history(start)).filter(({ seq }) => seq <= end);
    assert.equal(
      expected.length,
      balls,
      'The simulator did not commit the full measurement range.',
    );
    for (const client of connections) {
      let previous = start;
      const seen = new Set<number>();
      disconnected += Number(client.socket.readyState !== WebSocket.OPEN);
      invalid += client.malformed();
      for (const { ball, receivedAt } of client.frames) {
        if (ball.seq <= start || ball.seq > end) continue;
        if (seen.has(ball.seq)) {
          duplicate++;
          continue;
        }
        seen.add(ball.seq);
        if (ball.seq !== previous + 1) outOfOrder++;
        previous = ball.seq;
        const age = receivedAt - Date.parse(ball.occurredAt);
        if (age < -margin || ball.occurredAt !== expected[ball.seq - start - 1]?.occurredAt)
          invalid++;
        const upper = age + margin;
        latency.push(upper);
        if (upper >= 1_000) late++;
      }
      missed += balls - seen.size;
    }
    const driftMs = Math.abs(Date.now() - now());
    latency.sort((a, b) => a - b);
    const report = {
      clients,
      balls,
      pairs: latency.length,
      clockMarginMs: margin,
      driftMs,
      p50Ms: percentile(latency, 0.5),
      p95Ms: percentile(latency, 0.95),
      p99Ms: percentile(latency, 0.99),
      maxMs: latency.at(-1) ?? null,
      missed,
      duplicate,
      outOfOrder,
      invalid,
      disconnected,
      late,
    };
    console.log(
      JSON.stringify({ timing: 'same host, occurredAt to receipt plus clock margin', ...report }),
    );
    assert.equal(latency.length, clients * balls);
    assert.deepEqual(
      [missed, duplicate, outOfOrder, invalid, disconnected, late],
      [0, 0, 0, 0, 0, 0],
    );
    assert.ok(driftMs <= margin, 'Wall clock moved during the latency measurement.');
  } finally {
    for (const connection of connections) connection.socket.terminate();
  }
}

assert.ok(values.smoke || values['same-host-load'], 'Choose --smoke or --same-host-load.');
assert.ok(
  !values['expect-chat-unavailable'] || values.smoke,
  'Select degraded chat only with --smoke.',
);
assert.equal(await (await request('/api/health', 200)).text(), '{"status":"ok"}');
await request('/api/readiness', 200);
await request('/', 200);
await request('/manifest.webmanifest', 200);
await request('/sw.js', 200);
if (values.smoke) {
  await checkReplay();
  const admin = await checkEngagement();
  console.log(
    JSON.stringify({
      httpsAndWss: 'pass',
      restContract: 'pass',
      replay: 'pass',
      chat: values['expect-chat-unavailable'] ? 'degraded-fail-closed' : 'approved',
      adminSimulation: admin ? 'pass' : 'credentials-not-supplied',
    }),
  );
}
if (values['same-host-load']) {
  await checkLoad();
  await checkReplay();
}
