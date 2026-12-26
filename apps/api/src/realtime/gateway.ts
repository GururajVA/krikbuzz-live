import { STATUS_CODES, type IncomingMessage, type Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { matchIdSchema, sequenceQuerySchema } from '@krikbuzz/shared';
import type { Redis } from 'ioredis';
import type { Logger } from 'pino';
import { WebSocketServer } from 'ws';
import type { readDeliveryPage } from '../matches/history.js';
import type { Database } from '../platform/database.js';
import { chatChannel, noticeSchema, scoreChannel } from './channels.js';
import {
  createChatPageReader,
  createIntelligencePageReader,
  createPageReader,
  createPredictionPageReader,
} from './pages.js';
import { createScoreSession } from './session.js';

const maxConnections = 5_000;
const maxUpgrades = 64;
const reconciliationMs = 350;
const ignore = () => undefined;

type Session = ReturnType<typeof createScoreSession>;
type Room = {
  id: string;
  channel: string;
  chatChannel: string;
  sessions: Set<Session>;
  head: bigint;
  revision: bigint;
  chatHead: bigint;
  intelligenceHead: bigint;
  ready: Promise<unknown>;
};
type GatewayOptions = {
  database: Database;
  subscriber: Redis;
  prefix: string;
  logger: Logger;
  origins: readonly string[];
  heartbeatMs?: number;
  maxSocketBytes?: number;
  readPage?: typeof readDeliveryPage;
};

export function attachScoreGateway(server: Server, options: GatewayOptions) {
  const { database, subscriber, prefix, logger } = options;
  const allowedOrigins = new Set(options.origins);
  const heartbeatMs = options.heartbeatMs ?? 25_000;
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 1024,
    perMessageDeflate: false,
  });
  const rooms = new Map<string, Room>();
  const channels = new Map<string, Room>();
  const pending = new Set<Room>();
  const upgrading = new Set<Duplex>();
  const page = createPageReader(database, options.readPage);
  const predictions = createPredictionPageReader(database);
  const chat = createChatPageReader(database);
  const intelligence = createIntelligencePageReader(database);
  let closed = false;
  let reconciling = false;

  const headFields = {
    currentEventSeq: true,
    predictionStream: { select: { revision: true } },
    chatStream: { select: { lastSeq: true } },
    intelligenceStream: { select: { revision: true } },
  } as const;

  function advance(
    room: Room,
    head: bigint,
    revision: bigint,
    chatHead: bigint,
    intelligenceHead: bigint,
  ) {
    if (
      head <= room.head &&
      revision <= room.revision &&
      chatHead <= room.chatHead &&
      intelligenceHead <= room.intelligenceHead
    )
      return;
    if (head > room.head) room.head = head;
    if (revision > room.revision) room.revision = revision;
    if (chatHead > room.chatHead) room.chatHead = chatHead;
    if (intelligenceHead > room.intelligenceHead) room.intelligenceHead = intelligenceHead;
    for (const session of room.sessions)
      session.notify(room.head, room.revision, room.chatHead, room.intelligenceHead);
  }

  async function reconcile() {
    reconciling = true;
    try {
      while (!closed && pending.size) {
        const reads = [...pending].map((room) => ({
          room,
          previous: room.head,
          revision: room.revision,
          chatHead: room.chatHead,
          intelligenceHead: room.intelligenceHead,
        }));
        pending.clear();
        const heads = await database.match.findMany({
          where: { id: { in: reads.map(({ room }) => room.id) } },
          select: { id: true, ...headFields },
        });
        const byId = new Map(heads.map((head) => [head.id, head]));
        for (const { room, previous, revision, chatHead, intelligenceHead } of reads) {
          if (rooms.get(room.id) !== room) continue;
          const head = byId.get(room.id);
          const predictionRevision = head?.predictionStream?.revision ?? 0n;
          const lastChat = head?.chatStream?.lastSeq ?? 0n;
          const lastIntelligence = head?.intelligenceStream?.revision ?? 0n;
          if (
            !head ||
            head.currentEventSeq < previous ||
            predictionRevision < revision ||
            lastChat < chatHead ||
            lastIntelligence < intelligenceHead
          ) {
            logger.error({ matchId: room.id }, 'Committed match cursor regressed');
            for (const session of room.sessions) session.close(1011, 'Match history unavailable');
          } else
            advance(room, head.currentEventSeq, predictionRevision, lastChat, lastIntelligence);
        }
      }
    } catch {
      logger.warn('Score stream will retry PostgreSQL reconciliation');
    } finally {
      reconciling = false;
    }
  }

  function refresh(active: Iterable<Room>) {
    for (const room of active) pending.add(room);
    if (!reconciling && !closed && pending.size) void reconcile();
  }

  function redisReady() {
    if (!channels.size) return;
    const ready = subscriber.subscribe(...channels.keys()).catch(ignore);
    for (const room of rooms.values()) room.ready = ready;
    refresh(rooms.values());
  }

  function notice(channel: string, message: string) {
    const room = channels.get(channel);
    if (!room || message.length > 160) return;
    try {
      const event = noticeSchema.safeParse(JSON.parse(message));
      if (!event.success) return;
      const data = event.data;
      if ('chatSeq' in data) {
        if (channel === room.chatChannel && BigInt(data.chatSeq) > room.chatHead) refresh([room]);
      } else if (
        channel === room.channel &&
        ('seq' in data
          ? BigInt(data.seq) > room.head
          : 'predictionRevision' in data
            ? BigInt(data.predictionRevision) > room.revision
            : BigInt(data.intelligenceRevision) > room.intelligenceHead)
      )
        refresh([room]);
    } catch {
      // A channel notice is advisory. Periodic primary reads recover its tail.
    }
  }

  function getRoom(id: string): Room {
    const known = rooms.get(id);
    if (known) return known;
    const channel = scoreChannel(prefix, id);
    const room: Room = {
      id,
      channel,
      chatChannel: chatChannel(prefix, id),
      head: 0n,
      revision: 0n,
      chatHead: 0n,
      intelligenceHead: 0n,
      sessions: new Set(),
      ready: Promise.resolve(),
    };
    rooms.set(id, room);
    channels.set(channel, room);
    channels.set(room.chatChannel, room);
    if (subscriber.status === 'ready')
      room.ready = subscriber.subscribe(channel, room.chatChannel).catch(ignore);
    return room;
  }

  function reject(socket: Duplex, status: number) {
    if (!socket.destroyed)
      socket.end(
        `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
  }

  async function join(room: Room, session: Session) {
    // Register before subscribing/capturing H. A durable head observed during replay is a bounded suffix buffer.
    room.sessions.add(session);
    session.notify(room.head, room.revision, room.chatHead, room.intelligenceHead);
    try {
      await room.ready;
      if (!room.sessions.has(session)) return;
      const previous = room.head;
      const previousRevision = room.revision;
      const previousChat = room.chatHead;
      const previousIntelligence = room.intelligenceHead;
      const match = await database.match.findUnique({
        where: { id: room.id },
        select: headFields,
      });
      const revision = match?.predictionStream?.revision ?? 0n;
      const chatHead = match?.chatStream?.lastSeq ?? 0n;
      const intelligenceHead = match?.intelligenceStream?.revision ?? 0n;
      if (
        !match ||
        match.currentEventSeq < previous ||
        revision < previousRevision ||
        chatHead < previousChat ||
        intelligenceHead < previousIntelligence
      ) {
        session.close(1011, 'Score history unavailable');
        return;
      }
      session.begin(match.currentEventSeq, revision, chatHead, intelligenceHead);
      advance(room, match.currentEventSeq, revision, chatHead, intelligenceHead);
    } catch {
      session.close(1011, 'Score stream temporarily unavailable');
    }
  }

  async function admit(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const url = URL.parse(request.url ?? '', 'http://gateway.local');
    if (!url || url.pathname !== '/ws') return reject(socket, 404);
    if (
      closed ||
      upgrading.size >= maxUpgrades ||
      sockets.clients.size + upgrading.size >= maxConnections
    )
      return reject(socket, 503);
    const origin = request.headers.origin;
    if (origin !== undefined && !allowedOrigins.has(origin)) return reject(socket, 403);
    const matchId = matchIdSchema.safeParse(url.searchParams.get('matchId'));
    const since = sequenceQuerySchema.safeParse(url.searchParams.get('since'));
    const chatSince = sequenceQuerySchema
      .optional()
      .safeParse(url.searchParams.get('chatSince') ?? undefined);
    const intelligenceSince = sequenceQuerySchema
      .optional()
      .safeParse(url.searchParams.get('intelligenceSince') ?? undefined);
    if (
      !matchId.success ||
      !since.success ||
      !chatSince.success ||
      !intelligenceSince.success ||
      url.searchParams.getAll('matchId').length !== 1 ||
      url.searchParams.getAll('since').length !== 1 ||
      url.searchParams.getAll('chatSince').length > 1 ||
      url.searchParams.getAll('intelligenceSince').length > 1
    )
      return reject(socket, 400);

    upgrading.add(socket);
    const deadline = setTimeout(() => socket.destroy(), 5_000).unref();
    try {
      const match = await database.match.findUnique({
        where: { publicId: matchId.data },
        select: {
          id: true,
          chatStream: headFields.chatStream,
          intelligenceStream: headFields.intelligenceStream,
        },
      });
      if (closed) return reject(socket, 503);
      if (!match) return reject(socket, 404);
      if (socket.destroyed || !socket.writable) return;
      sockets.handleUpgrade(request, socket, head, (client) => {
        const room = getRoom(match.id);
        const session = createScoreSession(
          client,
          BigInt(since.data),
          chatSince.data === undefined ? (match.chatStream?.lastSeq ?? 0n) : BigInt(chatSince.data),
          intelligenceSince.data === undefined
            ? (match.intelligenceStream?.revision ?? 0n)
            : BigInt(intelligenceSince.data),
          (after, through) => page(room.id, after, through),
          (after, through) => predictions(room.id, after, through),
          (after, through) => chat(room.id, after, through),
          (after, through) => intelligence(room.id, after, through),
          () => {
            room.sessions.delete(session);
            if (!room.sessions.size) {
              pending.delete(room);
              rooms.delete(room.id);
              channels.delete(room.channel);
              channels.delete(room.chatChannel);
              if (subscriber.status === 'ready')
                void subscriber.unsubscribe(room.channel, room.chatChannel).catch(ignore);
            }
          },
          () => logger.warn({ matchId: room.id }, 'Unable to read or write the score stream'),
          heartbeatMs,
          options.maxSocketBytes,
        );
        void join(room, session);
      });
    } catch {
      reject(socket, 503);
    } finally {
      clearTimeout(deadline);
      upgrading.delete(socket);
    }
  }

  function upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    socket.on('error', ignore);
    void admit(request, socket, head);
  }

  server.on('upgrade', upgrade);
  subscriber.on('ready', redisReady);
  subscriber.on('message', notice);
  const tail = setInterval(() => refresh(rooms.values()), reconciliationMs).unref();
  const heartbeats = setInterval(
    () => {
      const now = Date.now();
      for (const room of rooms.values())
        for (const session of room.sessions) session.heartbeat(now);
    },
    Math.min(1_000, Math.max(20, heartbeatMs / 2)),
  ).unref();

  return {
    close() {
      closed = true;
      clearInterval(tail);
      clearInterval(heartbeats);
      subscriber.off('ready', redisReady);
      subscriber.off('message', notice);
      for (const socket of upgrading) reject(socket, 503);
      for (const room of rooms.values())
        for (const session of room.sessions) session.close(1012, 'Gateway restarting');
      return new Promise<void>((resolve, rejectClose) => {
        sockets.close((error) => (error ? rejectClose(error) : resolve()));
      });
    },
  };
}
