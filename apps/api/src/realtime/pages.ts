import { ballEventSchema } from '@krikbuzz/shared';
import { readDeliveryPage } from '../matches/history.js';
import type { Database } from '../platform/database.js';

const pageSize = 32;
const cacheSize = 32;
const maxParallelReads = 16;
export const MAX_SOCKET_BYTES = 64 * 1024;

export class RealtimeCapacityError extends Error {}
export type Frame = { seq: bigint; payload: string; bytes: number };

export function createPageReader(database: Database, read = readDeliveryPage) {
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

    const load = read(database, matchId, after, end, pageSize)
      .then((rows) => {
        const frames = rows.map((row) => {
          const event = ballEventSchema.parse(row.event);
          if (BigInt(event.seq) !== row.seq) throw new Error('Invalid persisted ball identity.');
          const payload = JSON.stringify({ type: 'ball', ...event });
          const bytes = Buffer.byteLength(payload);
          if (bytes > MAX_SOCKET_BYTES) throw new Error('Persisted ball exceeds the frame budget.');
          return { seq: row.seq, payload, bytes };
        });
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
