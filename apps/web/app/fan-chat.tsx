'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  chatHistorySchema,
  chatRequestSchema,
  chatResponseSchema,
  MAX_CHAT_CHARACTERS,
  type ChatMessage,
} from '@krikbuzz/shared';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { ApiRequestError, matchEndpoint, requestApi } from './api-client';
import { useAuth } from './auth/auth-session';
import { useFeedReading } from './feed-reading';
import { PanelSkeleton } from './panel-state';
import type { StreamStatus } from './use-match-stream';

function errorText(error: Error) {
  return error instanceof ApiRequestError ? error.message : 'Unable to connect to fan chat.';
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

export function FanChat({
  matchId,
  live,
  status,
  connectionEpoch,
}: {
  matchId: string;
  live: ChatMessage[];
  status: StreamStatus;
  connectionEpoch: number;
}) {
  const session = useAuth((state) => state.session);
  const client = useQueryClient();
  const endpoint = `${matchEndpoint(matchId)}/chat`;
  const [text, setText] = useState('');
  const [older, setOlder] = useState<{ messages: ChatMessage[]; nextBefore: number | null }>();
  const [cooldown, setCooldown] = useState(0);
  const pendingKey = useRef<{ key: string; text: string; userId: string } | undefined>(undefined);

  const history = useQuery({
    queryKey: ['chat-history', matchId, connectionEpoch],
    queryFn: ({ signal }) => requestApi(endpoint, chatHistorySchema, { signal }),
    placeholderData: (previous) => previous,
    retry: false,
  });
  const before = older ? older.nextBefore : history.data?.nextBefore;
  const load = useMutation({
    mutationFn: async (cursor: number) =>
      requestApi(`${endpoint}?before=${cursor}`, chatHistorySchema),
    onSuccess: (page) =>
      setOlder((previous) => ({
        messages: [...(previous?.messages ?? []), ...page.messages],
        nextBefore: page.nextBefore,
      })),
  });
  const send = useMutation({
    mutationFn: async (payload: { token: string; key: string; text: string }) =>
      requestApi(endpoint, chatResponseSchema, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${payload.token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': payload.key,
        },
        body: JSON.stringify({ text: payload.text }),
      }),
    onSuccess: () => {
      pendingKey.current = undefined;
      setText('');
      void client.invalidateQueries({ queryKey: ['chat-history', matchId] });
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.retryAfter > 0)
        setCooldown(Math.min(error.retryAfter, 60));
    },
  });

  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(cooldown - 1), 1_000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const unique = new Map<number, ChatMessage>();
  for (const message of [
    ...(older?.messages ?? []),
    ...(history.data?.messages ?? []),
    ...live,
    ...(send.data ? [send.data.message] : []),
  ]) {
    if (message.matchId === matchId) unique.set(message.seq, message);
  }
  const messages = [...unique.values()].sort((first, second) => second.seq - first.seq);
  const reading = useFeedReading(messages);
  const valid = chatRequestSchema.safeParse({ text });

  return (
    <section className="panel fan-chat" aria-labelledby="chat-heading">
      <div className="panel-heading">
        <h2 id="chat-heading">Fan chat</h2>
      </div>
      {status === 'offline' && (
        <p role="status">You’re offline. Chat will reconnect when you return.</p>
      )}
      {status === 'reconnecting' && <p role="status">Reconnecting to fan chat…</p>}
      {session ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid.success || send.isPending || cooldown || status === 'offline') return;
            const value = valid.data.text;
            const remembered = pendingKey.current;
            const userId = session.user.id;
            const key =
              remembered?.text === value && remembered.userId === userId
                ? remembered.key
                : crypto.randomUUID();
            pendingKey.current = { key, text: value, userId };
            send.mutate({ key, token: session.token, text: value });
          }}
        >
          <label htmlFor="chat-message">Message</label>
          <textarea
            id="chat-message"
            rows={2}
            value={text}
            aria-describedby="chat-count"
            disabled={send.isPending}
            onChange={(event) => {
              setText(event.target.value);
              send.reset();
            }}
          />
          <div className="chat-compose-actions">
            <span id="chat-count">
              {Array.from(text).length}/{MAX_CHAT_CHARACTERS}
            </span>
            <button
              type="submit"
              disabled={!valid.success || send.isPending || !!cooldown || status === 'offline'}
            >
              {send.isPending ? 'Reviewing…' : cooldown ? `Retry in ${cooldown}s` : 'Send'}
            </button>
          </div>
          {send.isError && <p role="alert">{errorText(send.error)}</p>}
          {send.isSuccess && <p role="status">Message posted.</p>}
        </form>
      ) : (
        <p>
          <Link href="/login">Log in</Link> to join the chat.
        </p>
      )}
      {history.isPending && <PanelSkeleton label="Loading fan chat" />}
      {history.isError && (
        <p role="alert">
          {errorText(history.error)}{' '}
          <button type="button" onClick={() => void history.refetch()}>
            Retry
          </button>
        </p>
      )}
      {history.isSuccess && !messages.length && <p>No messages yet.</p>}
      <span className="sr-only" aria-live="polite">
        {reading.newCount > 0 ? 'New chat messages available.' : ''}
      </span>
      {reading.newCount > 0 && (
        <div className="feed-notice">
          <button type="button" onClick={reading.follow}>
            {reading.newCount} new {reading.newCount === 1 ? 'message' : 'messages'} ↑
          </button>
        </div>
      )}
      {!!reading.visible.length && (
        <div
          className="feed-viewport chat-viewport"
          tabIndex={0}
          aria-label="Chat history"
          id={reading.viewportId}
          onScroll={reading.onScroll}
        >
          <ol className="chat-messages" aria-label="Messages, newest first">
            {reading.visible.map((message) => (
              <li key={message.seq}>
                <div>
                  <strong>{message.authorName}</strong>
                  <time dateTime={message.createdAt}>
                    {timeFormat.format(new Date(message.createdAt))}
                  </time>
                </div>
                <p>{message.text}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
      {typeof before === 'number' && (
        <button type="button" disabled={load.isPending} onClick={() => load.mutate(before)}>
          {load.isPending ? 'Loading messages…' : 'Load older messages'}
        </button>
      )}
      {load.isError && <p role="alert">{errorText(load.error)}</p>}
    </section>
  );
}
