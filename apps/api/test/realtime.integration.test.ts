import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createHttpServer } from 'node:http';
import { createConnection, createServer, type Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import type { DeliveryOutcome } from '@krikbuzz/shared';
import { afterAll, expect, test } from 'vitest';
import WebSocket from 'ws';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { closeRedisConnection, createRedisConnection } from '../src/platform/redis.js';
import { readDeliveryPage } from '../src/matches/history.js';
import type { GeneratorInput } from '../src/matches/generator.js';
import { advanceMatch, DELIVERY_INTERVAL_MS } from '../src/matches/simulation.js';
import { scoreChannel } from '../src/realtime/channels.js';
import { attachScoreGateway } from '../src/realtime/gateway.js';
import { assertBenchmark, measureDelivery } from '../test-support/realtime-load.js';
import {
  collect,
  createTestMatch,
  listenPort,
  matchSocketUrl,
  startTestService,
  testServices,
  until,
} from '../test-support/realtime.js';

const services = testServices();
const database = createDatabase(services.databaseUrl);
const logger = createLogger('realtime-test', 'silent');

afterAll(async () => {
  await database.$disconnect();
});

function writer(publicId: string, completeCycles = false) {
  let time = Date.now();
  return async () => {
    const options = completeCycles
      ? {
          generate: ({ inningsNumber, state }: GeneratorInput): DeliveryOutcome =>
            ({
              kind: inningsNumber === 1 ? 'legal' : 'wide',
              source: 'bat',
              boundary: 0,
              runningRuns: 0,
              dismissal:
                inningsNumber === 1
                  ? { kind: 'bowled', batterId: state.strikerId!, fielderId: null }
                  : null,
            }) as const,
        }
      : {};
    const result = await advanceMatch(database, publicId, {
      ...options,
      now: () => new Date(time),
    });
    time += DELIVERY_INTERVAL_MS;
    if (result.status !== 'committed') throw new Error('Expected an isolated delivery commit.');
    return result.ball;
  };
}

async function dependencyFaultProxy(connectionUrl: string, defaultPort: number) {
  const address = new URL(connectionUrl);
  const target = { host: address.hostname, port: Number(address.port || defaultPort) };
  const active = new Set<Socket>();
  let available = true;
  const server = createServer((socket) => {
    if (!available) {
      socket.destroy();
      return;
    }
    const upstream = createConnection(target);
    active.add(socket);
    socket.once('close', () => {
      active.delete(socket);
      upstream.destroy();
    });
    upstream.once('close', () => socket.destroy());
    socket.on('error', () => socket.destroy());
    upstream.on('error', () => upstream.destroy());
    socket.pipe(upstream).pipe(socket);
  });
  const port = await listenPort(server);
  address.hostname = '127.0.0.1';
  address.port = String(port);
  const cut = () => {
    available = false;
    for (const socket of active) socket.destroy();
  };
  return {
    url: address.href,
    cut,
    restore() {
      available = true;
    },
    async close() {
      cut();
      const closed = once(server, 'close');
      server.close();
      await closed;
    },
  };
}

test('delivers every ball to 50 simultaneous clients on two API processes within one second', async () => {
  const result = await measureDelivery({
    clients: 50,
    balls: 12,
    maxLatencyMs: 1_000,
    accelerated: true,
  });
  console.info(JSON.stringify({ websocketLoad: result }));
  assertBenchmark(result);
}, 45_000);

test('recovers the last unpublished ball during Redis interruption and resumes on a restarted gateway', async () => {
  const proxy = await dependencyFaultProxy(services.redisUrl, 6379);
  const match = await createTestMatch(database);
  const config = { ...services, redisUrl: proxy.url, prefix: `fault-${randomUUID()}` };
  const redis = createRedisConnection(services.redisUrl, 'api', logger);
  const children: Awaited<ReturnType<typeof startTestService>>[] = [];
  const clients: ReturnType<typeof collect>[] = [];
  const write = writer(match.publicId);
  const channel = scoreChannel(config.prefix, match.id);
  const subscribe = (port: number, cursor: number) => {
    const client = collect(matchSocketUrl(port, match.publicId, cursor));
    clients.push(client);
    return client;
  };
  const published = (seq: number) =>
    database.matchEventOutbox.findUniqueOrThrow({
      where: { matchId_seq: { matchId: match.id, seq: BigInt(seq) } },
    });
  try {
    const first = await startTestService('server', config);
    children.push(first);
    const second = await startTestService('server', config);
    children.push(second);
    children.push(await startTestService('relay', config));
    const a = subscribe(first.port, 0);
    const b = subscribe(second.port, 0);
    await Promise.all([a.ready, b.ready]);
    await until(async () => Number((await redis.pubsub('NUMSUB', channel))[1]) === 2 || undefined);
    await write();
    await until(() => (a.messages.length === 1 && b.messages.length === 1) || undefined);
    await until(async () => (await published(1)).publishedAt ?? undefined);

    proxy.cut();
    await until(async () => Number((await redis.pubsub('NUMSUB', channel))[1]) === 0 || undefined);
    await write();
    await until(() => (a.messages.length === 2 && b.messages.length === 2) || undefined);
    expect((await published(2)).publishedAt).toBeNull();
    expect(b.messages.map(({ seq }) => seq)).toEqual([1, 2]);

    await second.stop();
    await b.closed;
    await write();
    await write();
    await until(() => a.messages.length === 4 || undefined);
    await database.matchEventOutbox.update({
      where: { matchId_seq: { matchId: match.id, seq: 2n } },
      data: {
        leaseUntil: new Date(Date.now() + 500),
        leaseToken: randomUUID(),
      },
    });
    proxy.restore();
    const restarted = await startTestService('server', config, second.port);
    children.push(restarted);
    const resumed = subscribe(restarted.port, b.messages.at(-1)!.seq);
    await resumed.ready;
    await write();
    await until(() => (a.messages.length === 5 && resumed.messages.length === 3) || undefined);
    for (const seq of [5, 4, 5, 9, 3])
      await redis.publish(channel, JSON.stringify({ version: 1, seq }));
    await until(async () => (await published(2)).publishedAt ?? undefined);
    await sleep(500);
    expect(a.messages.map(({ seq }) => seq)).toEqual([1, 2, 3, 4, 5]);
    expect(resumed.messages.map(({ seq }) => seq)).toEqual([3, 4, 5]);
    expect((await published(2)).leaseToken).toBeNull();
  } finally {
    for (const client of clients) client.socket.terminate();
    await Promise.allSettled(children.map((child) => child.stop()));
    await Promise.all([proxy.close(), closeRedisConnection(redis)]);
    await match.remove();
  }
}, 45_000);

test('liveness survives a PostgreSQL connection cut and a recovered gateway replays the durable suffix', async () => {
  const proxy = await dependencyFaultProxy(services.databaseUrl, 5432);
  const match = await createTestMatch(database);
  const service = await startTestService('server', {
    ...services,
    databaseUrl: proxy.url,
    prefix: `database-fault-${randomUUID()}`,
  });
  const origin = `http://127.0.0.1:${service.port}`;
  const write = writer(match.publicId);
  const first = collect(matchSocketUrl(service.port, match.publicId, 0));
  let resumed: ReturnType<typeof collect> | undefined;
  try {
    await first.ready;
    await write();
    await until(() => first.messages.length === 1 || undefined);
    proxy.cut();
    const readiness = await fetch(`${origin}/api/readiness`);
    expect(readiness.status).toBe(503);
    expect(await readiness.json()).toMatchObject({ dependencies: { postgres: 'unavailable' } });
    const liveness = await fetch(`${origin}/api/health`);
    expect(liveness.status).toBe(200);
    expect(await liveness.text()).toBe('{"status":"ok"}');

    first.socket.close();
    await first.closed;
    await write();
    await write();
    proxy.restore();
    await until(async () => (await fetch(`${origin}/api/readiness`)).ok || undefined);
    resumed = collect(matchSocketUrl(service.port, match.publicId, 1));
    await resumed.ready;
    await write();
    await until(() => resumed!.messages.length === 3 || undefined);
    expect(resumed.messages.map(({ seq }) => seq)).toEqual([2, 3, 4]);
    expect(resumed.invalid).toBe(0);
  } finally {
    first.socket.terminate();
    resumed?.socket.terminate();
    await service.stop();
    await proxy.close();
    await match.remove();
  }
}, 45_000);

test('extends replay with new commits made after watermark capture and isolates match channels', async () => {
  const match = await createTestMatch(database);
  const other = await createTestMatch(database);
  const subscriber = createRedisConnection(services.redisUrl, 'subscriber', logger);
  const server = createHttpServer();
  function barrier() {
    let open = () => {};
    const wait = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { wait, open };
  }
  const started = barrier();
  const release = barrier();
  const write = writer(match.publicId, true);
  let capturedPageEnd: bigint | undefined;
  const gateway = attachScoreGateway(server, {
    database,
    subscriber,
    logger,
    prefix: `race-${randomUUID()}`,
    origins: [],
    async readPage(db, id, after, through, take) {
      if (id === match.id && after === 1n && capturedPageEnd === undefined) {
        capturedPageEnd = through;
        started.open();
        await release.wait;
      }
      return readDeliveryPage(db, id, after, through, take);
    },
  });
  const port = await listenPort(server);
  void subscriber.connect().catch(() => undefined);
  const clients: ReturnType<typeof collect>[] = [];
  try {
    const original = collect(matchSocketUrl(port, match.publicId, 0));
    clients.push(original);
    await original.ready;
    await write();
    await until(() => original.messages[0]?.seq);
    original.socket.terminate();
    await original.closed;
    for (let i = 0; i < 39; i++) await write();
    const resumed = collect(matchSocketUrl(port, match.publicId, original.messages[0]!.seq));
    const separate = collect(matchSocketUrl(port, other.publicId, 0));
    clients.push(resumed, separate);
    await Promise.all([resumed.ready, separate.ready, started.wait]);
    expect(capturedPageEnd).toBe(33n);
    await write();
    await write();
    await writer(other.publicId)();
    await until(() => separate.messages.length === 1 || undefined);
    release.open();
    await until(() => resumed.messages.length === 41 || undefined);
    await write();
    await until(() => resumed.messages.length === 42 || undefined);
    const stored = await database.delivery.findMany({
      where: { matchId: match.id, seq: { gt: 1n } },
      orderBy: { seq: 'asc' },
      select: { seq: true, cycleId: true },
    });
    expect(new Set(stored.map(({ cycleId }) => cycleId)).size).toBeGreaterThan(1);
    expect(resumed.messages.map(({ seq, matchId }) => [seq, matchId])).toEqual(
      stored.map(({ seq }) => [Number(seq), match.publicId]),
    );
    expect(separate.messages.map(({ matchId }) => matchId)).toEqual([other.publicId]);
  } finally {
    release.open();
    for (const client of clients) client.socket.terminate();
    await gateway.close();
    server.close();
    await closeRedisConnection(subscriber);
    await Promise.all([match.remove(), other.remove()]);
  }
}, 30_000);

test('validates handshakes, removes a stale connection and rejects a reader over the buffer budget', async () => {
  const match = await createTestMatch(database);
  const subscriber = createRedisConnection(services.redisUrl, 'subscriber', logger);
  const server = createHttpServer();
  const gateway = attachScoreGateway(server, {
    database,
    subscriber,
    logger,
    prefix: `lifecycle-${randomUUID()}`,
    origins: ['http://127.0.0.1:3100'],
    heartbeatMs: 100,
    maxSocketBytes: 50,
  });
  const port = await listenPort(server);
  const root = `ws://127.0.0.1:${port}/ws`;
  const url = matchSocketUrl(port, match.publicId, 0);
  const clients: ReturnType<typeof collect>[] = [];
  function status(input: string, options?: WebSocket.ClientOptions) {
    return new Promise<number | undefined>((resolve, reject) => {
      const socket = new WebSocket(input, { handshakeTimeout: 2_000, ...options });
      socket.once('unexpected-response', (_request, response) => {
        response.resume();
        resolve(response.statusCode);
        socket.terminate();
      });
      socket.on('error', reject);
      socket.once('open', () => {
        socket.terminate();
        reject(new Error('Invalid upgrade succeeded.'));
      });
    });
  }
  try {
    await expect(status(`${root}?matchId=${match.publicId}`)).resolves.toBe(400);
    await expect(status(`${url}&since=0`)).resolves.toBe(400);
    await expect(status(`${root}?matchId=demo&since=9007199254740992`)).resolves.toBe(400);
    await expect(status(`${root}?matchId=missing&since=0`)).resolves.toBe(404);
    await expect(status(url, { origin: 'https://untrusted.example' })).resolves.toBe(403);
    const ahead = collect(matchSocketUrl(port, match.publicId, 1));
    const zombie = collect(url, { autoPong: false });
    const slow = collect(url);
    clients.push(ahead, zombie, slow);
    await Promise.all(clients.map((client) => client.ready));
    await expect(ahead.closed).resolves.toBe(1008);
    await expect(zombie.closed).resolves.toBe(1006);
    await writer(match.publicId)();
    await expect(slow.closed).resolves.toBe(1013);
    expect(slow.messages).toHaveLength(0);
  } finally {
    for (const client of clients) client.socket.terminate();
    await gateway.close();
    server.close();
    await closeRedisConnection(subscriber);
    await match.remove();
  }
});
