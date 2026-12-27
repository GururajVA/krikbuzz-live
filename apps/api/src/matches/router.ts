import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  ballEventSchema,
  matchIdSchema,
  sequenceQuerySchema,
  type MatchFeed,
} from '@krikbuzz/shared';
import { Router } from 'express';
import { createIntelligenceRouter, type IntelligenceOptions } from '../ai/router.js';
import { authenticate, requireRole } from '../auth/middleware.js';
import { createChatRouter, type ChatOptions } from '../chat/router.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { createPredictionRouter } from '../predictions/router.js';
import type { VapidConfig } from '../push/config.js';
import { createPushRouter } from '../push/router.js';
import { readDeliveryPage } from './history.js';
import { advanceMatch } from './simulation.js';

const sequenceSchema = sequenceQuerySchema.optional();
const maximumHistoryStreams = 32;

function matchId(value: unknown): string {
  const parsed = matchIdSchema.safeParse(value);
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
    const rows = await readDeliveryPage(database, matchId, cursor, head, 128);
    for (const row of rows) {
      yield `${cursor === after ? '' : ','}${JSON.stringify(row.event)}`;
      cursor = row.seq;
    }
  }
  yield ']}';
}

export function createMatchesRouter(
  database: Database,
  signingSecret: string,
  chat?: ChatOptions,
  intelligence?: IntelligenceOptions,
  vapid?: VapidConfig,
  simulationIntervalMs?: number,
) {
  const router = Router();
  let historyStreams = 0;
  router.use('/matches/:id', createPredictionRouter(database, signingSecret));
  if (chat) router.use('/matches/:id', createChatRouter(database, signingSecret, chat));
  if (intelligence)
    router.use('/matches/:id', createIntelligenceRouter(database, signingSecret, intelligence));
  router.use('/matches/:id', createPushRouter(database, signingSecret, vapid));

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
    if (historyStreams >= maximumHistoryStreams) {
      response.setHeader('Retry-After', 1);
      throw new ApiError(503, 'HISTORY_BUSY', 'Match history is busy. Try again shortly.');
    }
    historyStreams++;
    try {
      const match = await database.match.findUnique({
        where: { publicId: id },
        select: { id: true, currentEventSeq: true },
      });
      if (!match) missingMatch();
      response.type('application/json').setHeader('Cache-Control', 'no-store');
      response.setTimeout(15_000, () => response.destroy());
      await pipeline(
        Readable.from(
          ballHistory(database, match.id, BigInt(cursor.data ?? 0), match.currentEventSeq),
        ),
        response,
      );
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ERR_STREAM_PREMATURE_CLOSE'
      ))
        throw error;
    } finally {
      historyStreams--;
    }
  });

  router.post(
    '/matches/:id/simulate',
    authenticate(database, signingSecret),
    requireRole('admin'),
    async (request, response) => {
      const result = await advanceMatch(database, matchId(request.params.id), {
        intervalMs: simulationIntervalMs,
      });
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
