import {
  ballEventSchema,
  intelligenceFrameSchema,
  predictionSettlementMessageSchema,
} from '@krikbuzz/shared';
import { chatMessageView } from '../chat/store.js';
import { readDeliveryPage } from '../matches/history.js';
import type { Database } from '../platform/database.js';

const pageSize = 32;
const cacheSize = 32;
const maxParallelReads = 16;
export const MAX_SOCKET_BYTES = 64 * 1024;

export class RealtimeCapacityError extends Error {}
export type Frame = { seq: bigint; payload: string; bytes: number };

function frame(seq: bigint, event: object): Frame {
  const payload = JSON.stringify(event);
  const bytes = Buffer.byteLength(payload);
  if (bytes > MAX_SOCKET_BYTES) throw new Error('Persisted event exceeds the frame budget.');
  return { seq, payload, bytes };
}

function cachePages(read: (matchId: string, after: bigint, end: bigint) => Promise<Frame[]>) {
  const cached = new Map<string, Frame[]>();
  const inFlight = new Map<string, Promise<Frame[]>>();

  return function page(matchId: string, after: bigint, through: bigint): Promise<Frame[]> {
    const limit = after + BigInt(pageSize);
    const end = through < limit ? through : limit;
    const key = `${matchId}:${after}:${end}`;
    const hit = cached.get(key);
    if (hit) return Promise.resolve(hit);
    const loading = inFlight.get(key);
    if (loading) return loading;
    if (inFlight.size >= maxParallelReads) return Promise.reject(new RealtimeCapacityError());

    const load = read(matchId, after, end)
      .then((frames) => {
        if (cached.size >= cacheSize) {
          const oldest = cached.keys().next().value;
          if (oldest !== undefined) cached.delete(oldest);
        }
        cached.set(key, frames);
        return frames;
      })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, load);
    return load;
  };
}

export function createPageReader(database: Database, read = readDeliveryPage) {
  return cachePages(async (matchId, after, end) => {
    const rows = await read(database, matchId, after, end, pageSize);
    return rows.map((row) => {
      const event = ballEventSchema.parse(row.event);
      if (BigInt(event.seq) !== row.seq) throw new Error('Invalid persisted ball identity.');
      return frame(row.seq, { type: 'ball', ...event });
    });
  });
}

export function createPredictionPageReader(database: Database) {
  return cachePages(async (matchId, after, end) => {
    const rows = await database.predictionUpdate.findMany({
      where: { matchId, revision: { gt: after, lte: end } },
      select: { revision: true, event: true },
      orderBy: { revision: 'asc' },
    });
    if (rows.length !== Number(end - after))
      throw new Error('Prediction stream contains an incomplete range.');
    return rows.flatMap(({ revision, event }, index) => {
      const update = predictionSettlementMessageSchema.parse(event);
      if (revision !== after + BigInt(index + 1) || BigInt(update.revision) !== revision)
        throw new Error('Invalid prediction revision.');
      const result = [frame(revision, update)];
      if (update.status === 'settled')
        result.push(
          frame(revision, {
            type: 'leaderboard_update',
            matchId: update.matchId,
            revision: update.revision,
            cycle: update.cycle,
          }),
        );
      return result;
    });
  });
}

export function createChatPageReader(database: Database) {
  return cachePages(async (matchId, after, end) => {
    const rows = await database.chatMessage.findMany({
      where: { matchId, seq: { gt: after, lte: end } },
      select: {
        seq: true,
        authorName: true,
        text: true,
        createdAt: true,
        stream: { select: { match: { select: { publicId: true } } } },
      },
      orderBy: { seq: 'asc' },
    });
    if (rows.length !== Number(end - after)) throw new Error('Chat stream has a missing range.');
    return rows.map((row, index) => {
      if (row.seq !== after + BigInt(index + 1)) throw new Error('Invalid chat sequence.');
      return frame(row.seq, { type: 'chat', ...chatMessageView(row.stream.match.publicId, row) });
    });
  });
}

export function createIntelligencePageReader(database: Database) {
  return cachePages(async (matchId, after, end) => {
    const rows = await database.intelligenceUpdate.findMany({
      where: { matchId, revision: { gt: after, lte: end } },
      select: { revision: true, event: true },
      orderBy: { revision: 'asc' },
    });
    if (rows.length !== Number(end - after))
      throw new Error('Intelligence stream has a missing range.');
    return rows.map(({ revision, event }, index) => {
      const update = intelligenceFrameSchema.parse(event);
      if (revision !== after + BigInt(index + 1) || BigInt(update.revision) !== revision)
        throw new Error('Invalid intelligence revision.');
      return frame(revision, update);
    });
  });
}
