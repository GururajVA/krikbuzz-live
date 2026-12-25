import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { seedDemoFixture } from '../prisma/demo-fixture.js';
import { advanceMatch, DELIVERY_INTERVAL_MS } from '../src/matches/simulation.js';
import { createDatabase } from '../src/platform/database.js';
import { createLogger } from '../src/platform/logger.js';
import { closeRedisConnection, createRedisConnection } from '../src/platform/redis.js';
import { scoreChannel } from '../src/realtime/channels.js';
import {
  collect,
  createTestMatch,
  matchSocketUrl,
  startTestService,
  testServices,
  until,
} from './realtime.js';

function percentile(sorted: number[], p: number) {
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] ?? null;
}

function metrics(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    max: sorted.at(-1) ?? null,
  };
}

export async function measureDelivery({
  clients,
  balls,
  maxLatencyMs,
  accelerated = false,
}: {
  clients: number;
  balls: number;
  maxLatencyMs: number;
  accelerated?: boolean;
}) {
  const config = { ...testServices(), prefix: `load-${randomUUID()}` };
  const database = createDatabase(config.databaseUrl);
  const redis = createRedisConnection(config.redisUrl, 'api', createLogger('load', 'silent'));
  const services: Awaited<ReturnType<typeof startTestService>>[] = [];
  const connections: ReturnType<typeof collect>[] = [];
  let fixture: Awaited<ReturnType<typeof createTestMatch>> | undefined;
  try {
    const [commitSetting] = await database.$queryRaw<
      { synchronous_commit: string }[]
    >`SHOW synchronous_commit`;
    const [fsyncSetting] = await database.$queryRaw<{ fsync: string }[]>`SHOW fsync`;
    assert.equal(commitSetting?.synchronous_commit, 'on');
    assert.equal(fsyncSetting?.fsync, 'on');
    await seedDemoFixture(database);
    if (accelerated) fixture = await createTestMatch(database);
    const match =
      fixture ?? (await database.match.findUniqueOrThrow({ where: { publicId: 'demo' } }));
    const baseline = Number(match.currentEventSeq);
    async function start(kind: 'server' | 'relay') {
      const service = await startTestService(kind, config);
      services.push(service);
      return service;
    }
    const started = await Promise.allSettled([start('server'), start('server'), start('relay')]);
    for (const item of started) if (item.status === 'rejected') throw item.reason;
    const [first, second] = started;
    assert.ok(first?.status === 'fulfilled' && second?.status === 'fulfilled');
    const ports = [first.value.port, second.value.port];
    for (let i = 0; i < clients; i++)
      connections.push(collect(matchSocketUrl(ports[i % 2]!, match.publicId, baseline)));
    await Promise.all(connections.map((connection) => connection.ready));
    await until(async () => {
      const subscribers = await redis.pubsub('NUMSUB', scoreChannel(config.prefix, match.id));
      return Number(subscribers[1]) === 2 || undefined;
    });

    const beforeCommit = new Map<number, number>();
    const afterCommit = new Map<number, number>();
    const wallStart = new Date().toISOString();
    let clock = Math.max(Date.now(), match.nextDeliveryAt?.getTime() ?? 0);
    for (let i = 0; i < balls;) {
      const result = await advanceMatch(database, match.publicId, {
        ...(accelerated ? { now: () => new Date(clock) } : {}),
        beforeCommit: (seq) => {
          beforeCommit.set(seq, performance.now());
        },
      });
      if (result.status === 'missing') throw new Error('The measured match was removed.');
      if (result.status === 'committed') {
        afterCommit.set(result.ball.seq, performance.now());
        assert.equal(
          result.ball.seq,
          baseline + i + 1,
          'Unexpected concurrent writer on the test match',
        );
        i++;
        clock += DELIVERY_INTERVAL_MS;
      }
      if (i < balls) {
        await sleep(
          accelerated
            ? 70
            : Math.max(10, (result.nextDeliveryAt?.getTime() ?? Date.now()) - Date.now()),
        );
      }
    }
    const last = baseline + balls;
    await until(
      () =>
        connections.every((client) => client.messages.some(({ seq }) => seq === last)) || undefined,
    ).catch(() => undefined);
    const committed = await database.delivery.findMany({
      where: { matchId: match.id, seq: { gt: BigInt(baseline), lte: BigInt(last) } },
      orderBy: { seq: 'asc' },
      select: { seq: true },
    });
    const expected = committed.map(({ seq }) => Number(seq));
    assert.equal(expected.length, balls);
    const countPublished = () =>
      database.matchEventOutbox.count({
        where: {
          matchId: match.id,
          seq: { gt: BigInt(baseline), lte: BigInt(last) },
          publishedAt: { not: null },
        },
      });
    await until(async () => (await countPublished()) === balls || undefined).catch(() => undefined);
    const outboxPublished = await countPublished();
    await sleep(400);
    const upper: number[] = [];
    const observed: number[] = [];
    let missed = 0,
      duplicates = 0,
      late = 0,
      unexpected = 0,
      outOfOrder = 0,
      disconnected = 0,
      maxFrameBytes = 0;
    for (const client of connections) {
      const seen = new Set<number>();
      let previous = baseline;
      unexpected += client.invalid;
      if (client.socket.readyState !== client.socket.OPEN) disconnected++;
      for (const { seq, at, matchId, bytes } of client.messages) {
        maxFrameBytes = Math.max(maxFrameBytes, bytes);
        const start = beforeCommit.get(seq);
        const end = afterCommit.get(seq);
        if (start === undefined || end === undefined || matchId !== match.publicId) {
          unexpected++;
          continue;
        }
        if (seen.has(seq)) {
          duplicates++;
          continue;
        }
        seen.add(seq);
        if (seq !== previous + 1) outOfOrder++;
        previous = seq;
        upper.push(at - start);
        observed.push(at - end);
        if (at - start >= maxLatencyMs) late++;
      }
      missed += expected.length - seen.size;
    }
    return {
      wallStart,
      wallEnd: new Date().toISOString(),
      clients,
      gateways: 2,
      balls,
      baseline,
      last,
      pairs: upper.length,
      maxLatencyMs,
      conservativeMs: metrics(upper),
      fromAcknowledgementMs: metrics(observed),
      missed,
      duplicates,
      late,
      unexpected,
      outOfOrder,
      disconnected,
      outboxPublished,
      maxFrameBytes,
      accelerated,
    };
  } finally {
    for (const client of connections) client.socket.terminate();
    await Promise.allSettled([
      ...services.map((service) => service.stop()),
      closeRedisConnection(redis),
    ]);
    try {
      await fixture?.remove();
    } finally {
      await database.$disconnect();
    }
  }
}

export function assertBenchmark(result: Awaited<ReturnType<typeof measureDelivery>>) {
  assert.equal(
    result.pairs,
    result.clients * result.balls,
    'Insufficient client-ball timing evidence',
  );
  assert.equal(
    result.outboxPublished,
    result.balls,
    'Unacknowledged outbox entries in the measured window',
  );
  assert.deepEqual(
    [
      result.missed,
      result.duplicates,
      result.late,
      result.unexpected,
      result.outOfOrder,
      result.disconnected,
    ],
    [0, 0, 0, 0, 0, 0],
  );
}

if (process.argv[1]?.endsWith('realtime-load.ts')) {
  const { values } = parseArgs({
    options: {
      clients: { type: 'string', default: '50' },
      balls: { type: 'string', default: '120' },
      'max-latency-ms': { type: 'string', default: '1000' },
    },
  });
  const [clients, balls, maxLatencyMs] = [
    Number(values.clients),
    Number(values.balls),
    Number(values['max-latency-ms']),
  ];
  if (
    ![clients, balls, maxLatencyMs].every((value) => Number.isSafeInteger(value) && value > 0) ||
    clients! > 128 ||
    balls! > 600
  )
    throw new Error('Use 1–128 clients, 1–600 balls and a positive millisecond threshold.');
  const result = await measureDelivery({
    clients: clients!,
    balls: balls!,
    maxLatencyMs: maxLatencyMs!,
  });
  console.log(JSON.stringify(result, null, 2));
  assertBenchmark(result);
}
