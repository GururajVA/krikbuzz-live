import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createConnection, createServer, type Socket } from 'node:net';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  chatFrameSchema,
  intelligenceFrameSchema,
  leaderboardMessageSchema,
  predictionSettlementMessageSchema,
} from '@krikbuzz/shared';
import WebSocket from 'ws';
import { seedDemoFixture } from '../prisma/demo-fixture.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import type { Database } from '../src/platform/database.js';
import { openStartingWindows } from '../src/predictions/windows.js';

export function testServices() {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  const redisUrl = process.env.TEST_REDIS_URL;
  if (!databaseUrl || !redisUrl)
    throw new Error('Set TEST_DATABASE_URL and TEST_REDIS_URL to isolated test services.');
  return { databaseUrl, redisUrl };
}

export async function until<T>(
  read: () => Promise<T | undefined> | T | undefined,
  timeout = 8_000,
): Promise<T> {
  const deadline = performance.now() + timeout;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await sleep(20);
  } while (performance.now() < deadline);
  throw new Error('Timed out waiting for the expected real-time state.');
}

export async function listenPort(server: ReturnType<typeof createServer>) {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Could not allocate a loopback port.');
  return address.port;
}

export async function dependencyFaultProxy(connectionUrl: string, defaultPort: number) {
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

async function freePort() {
  const server = createServer();
  const port = await listenPort(server);
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

export async function startTestService(
  kind: 'server' | 'relay',
  config: {
    databaseUrl: string;
    redisUrl: string;
    prefix: string;
    measure?: boolean;
  },
  reusePort?: number,
) {
  const port = reusePort ?? (await freePort());
  const imports = config.measure ? ['--import', './test-support/load-metrics.mjs'] : [];
  const child = spawn(process.execPath, ['--import', 'tsx', ...imports, `src/${kind}.ts`], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOG_LEVEL: 'info',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_URL: config.databaseUrl,
      REDIS_URL: config.redisUrl,
      REALTIME_CHANNEL_PREFIX: config.prefix,
      CORS_ORIGINS: 'http://127.0.0.1:3100',
      AI_PROVIDER: '',
    },
    stdio: config.measure ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  let redisWasReady = false;
  let publicationDeferred = false;
  let spawnError: string | undefined;
  const append = (chunk: Buffer) => {
    logs = (logs + chunk.toString()).slice(-2_500);
    redisWasReady ||= logs.includes('"redisRole":"relay","msg":"Redis connection ready"');
    publicationDeferred ||= logs.includes('Outbox publication deferred.');
  };
  child.stdout?.on('data', append);
  child.stderr?.on('data', append);
  child.once('error', (error: NodeJS.ErrnoException) => {
    spawnError = error.code ?? 'unknown';
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  function diagnostics() {
    return {
      kind,
      exitCode: child.exitCode,
      signal: child.signalCode,
      spawnError,
      redisWasReady,
      publicationDeferred,
    };
  }
  function assertRunning() {
    if (spawnError || child.exitCode !== null || child.signalCode !== null)
      throw new Error(`Test service stopped: ${JSON.stringify(diagnostics())}`);
  }
  const stop = async () => {
    if (!spawnError && child.exitCode === null && child.signalCode === null) child.kill();
    await closed;
  };
  try {
    await until(async () => {
      const ready = kind === 'server' ? 'API listening' : 'Outbox relay started';
      assertRunning();
      return logs.includes(ready) || undefined;
    }, 15_000);
    async function measure(command: 'start-measurement' | 'end-measurement') {
      const reply = once(child, 'message', { signal: AbortSignal.timeout(5_000) });
      child.send(command);
      const [result] = await reply;
      return result as Record<string, unknown>;
    }
    async function waitForRelayRedis(timeout?: number) {
      try {
        await until(() => {
          assertRunning();
          return redisWasReady || undefined;
        }, timeout);
      } catch (error) {
        throw new Error(`Relay Redis readiness failed: ${JSON.stringify(diagnostics())}`, {
          cause: error,
        });
      }
    }
    return { port, stop, measure, diagnostics, assertRunning, waitForRelayRedis };
  } catch (error) {
    await stop();
    throw error;
  }
}

export function matchSocketUrl(port: number, matchId: string, since: number) {
  const url = new URL('/ws', `ws://127.0.0.1:${port}`);
  url.searchParams.set('matchId', matchId);
  url.searchParams.set('since', String(since));
  return url.href;
}

type Receipt = { seq: number; at: number; bytes: number; matchId: string };
type Update =
  | ReturnType<typeof predictionSettlementMessageSchema.parse>
  | ReturnType<typeof leaderboardMessageSchema.parse>;

export function collect(url: string, options?: WebSocket.ClientOptions) {
  const socket = new WebSocket(url, { handshakeTimeout: 5_000, ...options });
  const messages: Receipt[] = [];
  const updates: Update[] = [];
  const chats: ReturnType<typeof chatFrameSchema.parse>[] = [];
  const intelligence: ReturnType<typeof intelligenceFrameSchema.parse>[] = [];
  const ready = once(socket, 'open');
  let invalid = 0;
  let code: number | undefined;
  const closed = new Promise<number>((resolve) =>
    socket.once('close', (value) => {
      code = value;
      resolve(value);
    }),
  );
  socket.on('error', () => undefined);
  socket.on('message', (data: Buffer) => {
    const at = performance.now();
    try {
      const ball = JSON.parse(data.toString()) as Partial<Receipt> & { type?: string };
      if (
        ball.type === 'ball' &&
        typeof ball.seq === 'number' &&
        Number.isSafeInteger(ball.seq) &&
        typeof ball.matchId === 'string'
      ) {
        messages.push({ seq: ball.seq, at, bytes: data.length, matchId: ball.matchId });
      } else if (ball.type === 'prediction_settlement')
        updates.push(predictionSettlementMessageSchema.parse(ball));
      else if (ball.type === 'leaderboard_update')
        updates.push(leaderboardMessageSchema.parse(ball));
      else if (ball.type === 'chat') chats.push(chatFrameSchema.parse(ball));
      else if (ball.type === 'commentary' || ball.type === 'innings_summary')
        intelligence.push(intelligenceFrameSchema.parse(ball));
      else invalid++;
    } catch {
      invalid++;
    }
  });
  return {
    socket,
    messages,
    updates,
    chats,
    intelligence,
    ready,
    closed,
    get invalid() {
      return invalid;
    },
    get code() {
      return code;
    },
  };
}

export async function removeTestPredictions(tx: Prisma.TransactionClient, ids: string[]) {
  const where = { matchId: { in: ids } };
  await tx.predictionUpdate.deleteMany({ where });
  await tx.predictionStream.deleteMany({ where });
  await tx.predictionSettlement.deleteMany({ where: { prediction: { window: where } } });
  await tx.prediction.deleteMany({ where: { window: where } });
  await tx.predictionWindow.deleteMany({ where });
}

export async function createTestMatch(database: Database) {
  await seedDemoFixture(database);
  const demo = await database.matchCycle.findFirstOrThrow({
    where: { ordinal: 1n, match: { publicId: 'demo' } },
    include: { teams: { include: { players: true } } },
  });
  const match = await database.match.create({
    data: {
      publicId: `ws-${randomUUID()}`,
      lastCycleOrdinal: 1n,
      cycles: {
        create: {
          ordinal: 1n,
          seed: demo.seed,
          rulesVersion: demo.rulesVersion,
          generatorVersion: demo.generatorVersion,
          teams: {
            create: demo.teams.map((team) => ({
              side: team.side,
              displayName: team.displayName,
              teamId: team.teamId,
              players: {
                create: team.players.map((player) => ({
                  playerId: player.playerId,
                  displayName: player.displayName,
                  battingOrder: player.battingOrder,
                  bowlingOrder: player.bowlingOrder,
                })),
              },
            })),
          },
        },
      },
    },
  });
  await database.$transaction((tx) => openStartingWindows(tx, match.id, 1n));

  return {
    ...match,
    async remove() {
      await database.$transaction(async (tx) => {
        await removeTestPredictions(tx, [match.id]);
        await tx.chatMessage.deleteMany({ where: { matchId: match.id } });
        await tx.chatStream.deleteMany({ where: { matchId: match.id } });
        const cycles = { matchId: match.id };
        await tx.matchEventOutbox.deleteMany({ where: { matchId: match.id } });
        await tx.delivery.deleteMany({ where: { matchId: match.id } });
        await tx.overState.deleteMany({ where: { innings: { cycle: cycles } } });
        await tx.innings.deleteMany({ where: { cycle: cycles } });
        await tx.cyclePlayer.deleteMany({ where: { team: { cycle: cycles } } });
        await tx.cycleTeam.deleteMany({ where: { cycle: cycles } });
        await tx.matchCycle.deleteMany({ where: cycles });
        await tx.match.delete({ where: { id: match.id } });
      });
    },
  };
}
