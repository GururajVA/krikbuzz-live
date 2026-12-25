import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ballEventSchema, type MatchFeed } from '@krikbuzz/shared';
import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../auth/middleware.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { advanceMatch } from './simulation.js';

const publicIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const sequenceSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,15})$/)
  .transform(BigInt)
  .refine((seq) => seq <= BigInt(Number.MAX_SAFE_INTEGER))
  .optional();

function matchId(value: unknown): string {
  const parsed = publicIdSchema.safeParse(value);
  if (!parsed.success) throw new ApiError(400, 'INVALID_MATCH_ID', 'Invalid match ID.');
  return parsed.data;
}

function missingMatch(): never {
  throw new ApiError(404, 'MATCH_NOT_FOUND', 'Match not found.');
}

async function* ballHistory(database: Database, matchId: string, after: bigint, head: bigint) {
  // Pin the inclusive high-water mark so ongoing writes cannot extend the response.
  yield '{"balls":[';
  let cursor = after;
  while (cursor < head) {
    const rows = await database.delivery.findMany({
      where: { matchId, seq: { gt: cursor, lte: head } },
      orderBy: { seq: 'asc' },
      take: 128,
      select: { seq: true, event: true },
    });
    if (!rows.length) throw new Error('Committed match history is incomplete.');
    for (const row of rows) {
      if (row.seq !== cursor + 1n)
        throw new Error('Committed match history contains a sequence gap.');
      yield `${cursor === after ? '' : ','}${JSON.stringify(row.event)}`;
      cursor = row.seq;
    }
  }
  yield ']}';
}

export function createMatchesRouter(database: Database, signingSecret: string) {
  const router = Router();

  router.get('/matches', async (_request, response) => {
    const records = await database.$transaction(
      (tx) =>
        tx.match.findMany({
          orderBy: { publicId: 'asc' },
          select: {
            publicId: true,
            nextDeliveryAt: true,
            cycles: {
              orderBy: { ordinal: 'desc' },
              take: 1,
              select: {
                id: true,
                teams: { orderBy: { side: 'desc' } },
                deliveries: { orderBy: { seq: 'desc' }, take: 1, select: { event: true } },
              },
            },
          },
        }),
      { isolationLevel: 'RepeatableRead' },
    );
    const matches: MatchFeed[] = records.map((match) => {
      const cycle = match.cycles[0];
      const latest = cycle?.deliveries[0];
      return {
        id: match.publicId,
        cycleId: cycle?.id ?? null,
        teams:
          cycle?.teams.map((team) => ({
            id: team.teamId,
            name: team.displayName,
            side: team.side,
          })) ?? [],
        latestBall: latest ? ballEventSchema.parse(latest.event) : null,
        nextDeliveryAt: match.nextDeliveryAt?.toISOString() ?? null,
      };
    });
    response.setHeader('Cache-Control', 'no-store');
    response.json({ matches });
  });

  router.get('/matches/:id/balls', async (request, response) => {
    const id = matchId(request.params.id);
    const cursor = sequenceSchema.safeParse(request.query.since);
    if (!cursor.success)
      throw new ApiError(400, 'INVALID_SEQUENCE', 'Since must be a nonnegative integer sequence.');
    const match = await database.match.findUnique({
      where: { publicId: id },
      select: { id: true, currentEventSeq: true },
    });
    if (!match) missingMatch();
    response.type('application/json').setHeader('Cache-Control', 'no-store');
    try {
      await pipeline(
        Readable.from(ballHistory(database, match.id, cursor.data ?? 0n, match.currentEventSeq)),
        response,
      );
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ERR_STREAM_PREMATURE_CLOSE'
      ))
        throw error;
    }
  });

  router.post(
    '/matches/:id/simulate',
    authenticate(database, signingSecret),
    requireRole('admin'),
    async (request, response) => {
      const result = await advanceMatch(database, matchId(request.params.id));
      if (result.status === 'missing') missingMatch();
      response.setHeader('Cache-Control', 'no-store');
      response.json({
        ball: result.status === 'committed' ? result.ball : null,
        nextDeliveryAt: result.nextDeliveryAt?.toISOString() ?? null,
      });
    },
  );

  return router;
}
