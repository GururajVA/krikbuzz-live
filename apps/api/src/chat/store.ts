import { chatMessageSchema, type PublicUser } from '@krikbuzz/shared';
import type { ChatMessage, Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';

export async function resolveChatMatch(database: Database, publicId: string) {
  const match = await database.match.findUnique({
    where: { publicId },
    select: { id: true, publicId: true },
  });
  if (!match) throw new ApiError(404, 'MATCH_NOT_FOUND', 'Match not found.');
  return match;
}

export function chatMessageView(
  publicId: string,
  row: Pick<ChatMessage, 'seq' | 'authorName' | 'text' | 'createdAt'>,
) {
  return chatMessageSchema.parse({
    matchId: publicId,
    seq: Number(row.seq),
    authorName: row.authorName,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  });
}

type Match = Awaited<ReturnType<typeof resolveChatMatch>>;
export async function findChatRequest(
  database: Prisma.TransactionClient,
  match: Match,
  userId: string,
  key: string,
  text: string,
) {
  const message = await database.chatMessage.findUnique({
    where: {
      matchId_authorId_idempotencyKey: { matchId: match.id, authorId: userId, idempotencyKey: key },
    },
  });
  if (message && message.text !== text)
    throw new ApiError(
      409,
      'CHAT_IDEMPOTENCY_CONFLICT',
      'This request ID belongs to a different message.',
    );
  return message ? chatMessageView(match.publicId, message) : undefined;
}

export function appendApprovedChat(
  database: Database,
  match: Match,
  user: PublicUser,
  text: string,
  requestId?: string,
) {
  return database.$transaction(async (tx) => {
    const lock = () => tx.$queryRaw<{ lastSeq: bigint }[]>`
      SELECT last_seq AS "lastSeq" FROM chat_streams WHERE match_id = ${match.id}::uuid FOR UPDATE
    `;
    let [stream] = await lock();
    if (!stream) {
      await tx.chatStream.createMany({ data: { matchId: match.id }, skipDuplicates: true });
      [stream] = await lock();
      if (!stream) throw new Error('Unable to initialize chat ordering.');
    }
    // A database check under the stream lock protects against an expired or lost Redis lease.
    if (requestId) {
      const duplicate = await findChatRequest(tx, match, user.id, requestId, text);
      if (duplicate) return { message: duplicate, created: false };
    }

    const seq = stream.lastSeq + 1n;
    const [row] = await tx.$queryRaw<
      Pick<ChatMessage, 'seq' | 'authorName' | 'text' | 'createdAt'>[]
    >`
      INSERT INTO chat_messages (match_id, seq, author_id, author_name, text, idempotency_key, created_at)
      VALUES (${match.id}::uuid, ${seq}, ${user.id}::uuid, ${user.name}, ${text}, ${requestId ?? null}::uuid, clock_timestamp())
      RETURNING seq, author_name AS "authorName", text, created_at AS "createdAt"
    `;
    if (!row) throw new Error('Unable to persist approved chat.');
    await tx.chatStream.update({ where: { matchId: match.id }, data: { lastSeq: seq } });
    return { message: chatMessageView(match.publicId, row), created: true };
  });
}

export async function readChatHistory(
  database: Database,
  match: Match,
  before: number | undefined,
  limit: number,
) {
  const rows = await database.chatMessage.findMany({
    where: { matchId: match.id, ...(before === undefined ? {} : { seq: { lt: BigInt(before) } }) },
    orderBy: { seq: 'desc' },
    take: limit + 1,
    select: { seq: true, authorName: true, text: true, createdAt: true },
  });
  const hasOlder = rows.length > limit;
  if (hasOlder) rows.pop();
  const nextBefore = hasOlder ? Number(rows.at(-1)?.seq) : null;
  return {
    messages: rows.reverse().map((row) => chatMessageView(match.publicId, row)),
    nextBefore,
  };
}
