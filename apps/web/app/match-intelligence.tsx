'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  askMatchResponseSchema,
  intelligenceResponseSchema,
  type BallEvent,
  type IntelligenceFrame,
} from '@krikbuzz/shared';
import { useState } from 'react';
import { useAuth } from './auth/auth-session';

async function request(url: string, options?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data: unknown = await response.json();
  if (!response.ok) {
    const error = data as { error?: { message?: string } } | null;
    const message = error?.error?.message ?? 'Match intelligence is temporarily unavailable.';
    const retry = response.headers.get('Retry-After');
    throw new Error(
      retry && /^\d+$/.test(retry) ? `${message} Retry in ${retry} seconds.` : message,
    );
  }
  return data;
}

export function MatchIntelligence({
  matchId,
  cycleId,
  ball,
  live,
  connectionEpoch,
}: {
  matchId: string;
  cycleId: string | null;
  ball: BallEvent | null;
  live: IntelligenceFrame[];
  connectionEpoch: number;
}) {
  const session = useAuth((state) => state.session);
  const [question, setQuestion] = useState('');
  const endpoint = `/api/matches/${encodeURIComponent(matchId)}`;
  const history = useQuery<{ updates: IntelligenceFrame[] }>({
    queryKey: ['intelligence', matchId, cycleId, connectionEpoch],
    placeholderData: (previous) => previous,
    retry: false,
    queryFn: async ({ signal }) =>
      intelligenceResponseSchema.parse(await request(`${endpoint}/intelligence`, { signal })),
  });
  const ask = useMutation({
    mutationFn: async (question: string) =>
      askMatchResponseSchema.parse(
        await request(`${endpoint}/ask`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
          },
          body: JSON.stringify({ question }),
        }),
      ),
  });
  const byId = new Map<string, IntelligenceFrame>();
  for (const update of [...(history.data?.updates ?? []), ...live]) {
    if (update.matchId !== matchId) continue;
    const key = `${update.type}:${update.seq}`;
    if ((byId.get(key)?.revision ?? 0) < update.revision) byId.set(key, update);
  }
  const updates = [...byId.values()].sort((first, second) => second.seq - first.seq);
  const commentary = updates
    .filter(
      (update): update is Extract<IntelligenceFrame, { type: 'commentary' }> =>
        update.type === 'commentary' && update.cycleId === cycleId,
    )
    .slice(0, 5);
  const summaries = updates.filter((update) => update.type === 'innings_summary').slice(0, 4);

  return (
    <div className="match-intelligence">
      <section className="prediction-card fan-chat" aria-labelledby="ask-match-heading">
        <h2 id="ask-match-heading">Ask the Match</h2>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (question.trim() && !ask.isPending) ask.mutate(question.trim());
          }}
        >
          <label htmlFor="match-question">Question about this match</label>
          <textarea
            id="match-question"
            rows={2}
            maxLength={300}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
              ask.reset();
            }}
            disabled={ask.isPending}
          />
          <div className="chat-compose-actions">
            <button
              type="button"
              disabled={ask.isPending}
              onClick={() => {
                setQuestion('Who is the top scorer?');
                ask.reset();
              }}
            >
              Top scorer?
            </button>
            <button type="submit" disabled={!question.trim() || ask.isPending}>
              {ask.isPending ? 'Checking match data…' : 'Ask'}
            </button>
          </div>
        </form>
        {ask.isError && <p role="alert">{ask.error.message}</p>}
        {ask.isSuccess && <p role="status">{ask.data.answer}</p>}
      </section>
      <section className="prediction-card fan-chat" aria-labelledby="commentary-heading">
        <h2 id="commentary-heading">Ball commentary</h2>
        {history.isPending && <p role="status">Loading commentary…</p>}
        {history.isError && (
          <p role="alert">
            Commentary history is unavailable.{' '}
            <button type="button" onClick={() => void history.refetch()}>
              Retry
            </button>
          </p>
        )}
        {history.isSuccess && !ball && !commentary.length && (
          <p>Commentary starts after the first delivery.</p>
        )}
        {history.isSuccess && ball && commentary[0]?.seq !== ball.seq && (
          <p role="status">Latest delivery commentary pending.</p>
        )}
        {!!commentary.length && (
          <ol className="chat-messages" aria-label="Recent commentary">
            {commentary.map((entry) => (
              <li key={entry.seq}>
                <div>
                  <strong>Delivery {entry.seq}</strong>
                  <small>
                    {entry.source === 'generated' ? 'AI commentary' : 'Scorecard commentary'}
                  </small>
                </div>
                <p>{entry.text}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="prediction-card fan-chat" aria-labelledby="innings-highlights-heading">
        <h2 id="innings-highlights-heading">Innings highlights</h2>
        {history.isPending && <p role="status">Loading highlights…</p>}
        {history.isError && (
          <p role="alert">
            Highlights history is unavailable.{' '}
            <button type="button" onClick={() => void history.refetch()}>
              Retry
            </button>
          </p>
        )}
        {history.isSuccess && !summaries.length && <p>Highlights appear after an innings ends.</p>}
        {!!summaries.length && (
          <ol className="chat-messages" aria-label="Recent innings">
            {summaries.map((entry) => (
              <li key={entry.inningsId}>
                <div>
                  <strong>
                    {entry.cycleId === cycleId ? '' : 'Previous fixture · '}Innings {entry.innings}
                  </strong>
                  <small>
                    {entry.source === 'generated' ? 'AI highlights' : 'Scorecard highlights'}
                  </small>
                </div>
                <ul>
                  {entry.highlights.map((highlight) => (
                    <li key={highlight}>{highlight}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
