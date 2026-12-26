'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import {
  askMatchResponseSchema,
  intelligenceResponseSchema,
  type BallEvent,
  type IntelligenceFrame,
} from '@krikbuzz/shared';
import { useMemo, useState } from 'react';
import { ApiRequestError, matchEndpoint, requestApi } from './api-client';
import { useAuth } from './auth/auth-session';
import { useFeedReading } from './feed-reading';
import { ballDescription, ballPosition } from './match-display';
import { PanelError, PanelSkeleton } from './panel-state';
import { BallToken } from './score-hero';
import type { StreamStatus } from './use-match-stream';
import { SpeakAnswer, useVoiceQuestion, VoiceControls } from './voice-question';

export function useIntelligence(
  matchId: string,
  cycleId: string | null,
  live: IntelligenceFrame[],
  connectionEpoch: number,
  enabled = true,
) {
  const history = useQuery<{ updates: IntelligenceFrame[] }>({
    queryKey: ['intelligence', matchId, cycleId, connectionEpoch],
    placeholderData: (previous) => previous,
    enabled,
    retry: false,
    queryFn: ({ signal }) =>
      requestApi(`${matchEndpoint(matchId)}/intelligence`, intelligenceResponseSchema, { signal }),
  });
  const updates = useMemo(() => {
    if (!enabled) return [];
    const byId = new Map<string, IntelligenceFrame>();
    for (const update of [...(history.data?.updates ?? []), ...live]) {
      if (update.matchId !== matchId) continue;
      const key = `${update.type}:${update.seq}`;
      if ((byId.get(key)?.revision ?? 0) < update.revision) byId.set(key, update);
    }
    return [...byId.values()].sort((a, b) => b.seq - a.seq);
  }, [enabled, history.data, live, matchId]);
  return { history, updates };
}

type Intelligence = ReturnType<typeof useIntelligence>;
type Commentary = Extract<IntelligenceFrame, { type: 'commentary' }>;

export function CommentaryTimeline({
  deliveries,
  cycleId,
  intelligence,
  historyPending,
  historyFailed,
  retryHistory,
}: {
  deliveries: BallEvent[];
  cycleId: string | null;
  intelligence: Intelligence;
  historyPending: boolean;
  historyFailed: boolean;
  retryHistory: () => void;
}) {
  const bySeq = new Map<number, { seq: number; ball?: BallEvent; commentary?: Commentary }>();
  for (const ball of deliveries) bySeq.set(ball.seq, { seq: ball.seq, ball });
  for (const update of intelligence.updates) {
    if (update.type !== 'commentary' || update.cycleId !== cycleId) continue;
    bySeq.set(update.seq, { ...bySeq.get(update.seq), seq: update.seq, commentary: update });
  }
  const entries = [...bySeq.values()].sort((a, b) => b.seq - a.seq).slice(0, 160);
  const reading = useFeedReading(entries);
  return (
    <section className="panel commentary-panel" aria-labelledby="commentary-heading">
      <div className="panel-heading">
        <h2 id="commentary-heading">Ball commentary</h2>
        <span>Newest first</span>
      </div>
      <span className="sr-only" aria-live="polite">
        {reading.newCount > 0 ? 'New deliveries available.' : ''}
      </span>
      {reading.newCount > 0 && (
        <div className="feed-notice">
          <button type="button" className="button secondary" onClick={reading.follow}>
            {reading.newCount} new {reading.newCount === 1 ? 'delivery' : 'deliveries'} ↑
          </button>
        </div>
      )}
      {historyFailed && (
        <PanelError message="Earlier deliveries could not be loaded." retry={retryHistory} />
      )}
      {intelligence.history.isError && (
        <PanelError
          message="Commentary history could not be loaded."
          retry={() => void intelligence.history.refetch()}
        />
      )}
      {!entries.length &&
        (historyPending || intelligence.history.isPending ? (
          <PanelSkeleton label="Loading commentary" />
        ) : (
          <p className="empty-copy">Deliveries will appear here as play begins.</p>
        ))}
      {!!reading.visible.length && (
        <div
          className="feed-viewport timeline-viewport"
          tabIndex={0}
          aria-label="Ball commentary timeline"
          id={reading.viewportId}
          onScroll={reading.onScroll}
        >
          <ol className="timeline">
            {reading.visible.map(({ seq, ball, commentary: original }) => {
              const commentary = bySeq.get(seq)?.commentary ?? original;
              const batter = ball?.scorecard.batters.find(
                ({ id }) => id === ball.delivery.strikerId,
              )?.name;
              const bowler = ball?.scorecard.bowlers.find(
                ({ id }) => id === ball.delivery.bowlerId,
              )?.name;
              return (
                <li
                  key={seq}
                  data-delivery-seq={seq}
                  data-outcome={
                    ball?.delivery.dismissal
                      ? 'wicket'
                      : ball?.delivery.boundary
                        ? 'boundary'
                        : undefined
                  }
                >
                  <span className="over-position">{ball ? ballPosition(ball) : `#${seq}`}</span>
                  {ball ? (
                    <BallToken ball={ball.delivery} />
                  ) : (
                    <span className="ball-token" aria-hidden="true">
                      •
                    </span>
                  )}
                  <div className="timeline-copy">
                    <div className="timeline-label">
                      <strong>
                        {bowler && batter ? `${bowler} to ${batter}` : 'Delivery commentary'}
                      </strong>
                      {ball && <span>{ballDescription(ball.delivery)}</span>}
                    </div>
                    {commentary ? (
                      <p>{commentary.text}</p>
                    ) : (
                      ball && (
                        <p>
                          {ball.innings.runs}/{ball.innings.wickets} after the delivery.
                        </p>
                      )
                    )}
                    {commentary && (
                      <small>
                        {commentary.source === 'generated'
                          ? 'AI commentary'
                          : 'Scorecard commentary'}
                      </small>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

export function InningsHighlights({
  intelligence,
  cycleId,
}: {
  intelligence: Intelligence;
  cycleId: string | null;
}) {
  const summaries = intelligence.updates
    .filter((update) => update.type === 'innings_summary')
    .slice(0, 4);
  return (
    <section className="panel highlights-panel" aria-labelledby="innings-highlights-heading">
      <div className="panel-heading">
        <h2 id="innings-highlights-heading">Innings highlights</h2>
      </div>
      {intelligence.history.isPending && <PanelSkeleton label="Loading highlights" />}
      {intelligence.history.isError && (
        <PanelError
          message="Highlights could not be loaded."
          retry={() => void intelligence.history.refetch()}
        />
      )}
      {intelligence.history.isSuccess && !summaries.length && (
        <p className="empty-copy">Highlights appear after an innings ends.</p>
      )}
      {summaries.length > 0 && (
        <ol className="highlight-list" aria-label="Recent innings">
          {summaries.map((entry) => (
            <li key={entry.inningsId}>
              <div>
                <strong>
                  {entry.cycleId !== cycleId ? 'Previous fixture · ' : ''}Innings {entry.innings}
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
  );
}

const suggestions = [
  ['Top scorer?', 'Who is the top scorer?'],
  ['Last over?', 'How many runs were scored in the last over?'],
  ['Chase target?', 'What are the target and remaining deliveries?'],
  ['Run rate?', 'What is the current run rate?'],
] as const;

export function AskMatch({
  matchId,
  ball,
  status,
}: {
  matchId: string;
  ball: BallEvent | null;
  status: StreamStatus;
}) {
  const session = useAuth((state) => state.session);
  const [question, setQuestion] = useState('');
  const ask = useMutation({
    mutationFn: (text: string) =>
      requestApi(`${matchEndpoint(matchId)}/ask`, askMatchResponseSchema, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
        },
        body: JSON.stringify({ question: text }),
      }),
  });
  const error = ask.error;
  const voice = useVoiceQuestion((text) => {
    setQuestion(text);
    ask.reset();
  });
  return (
    <section className="panel ask-panel" aria-labelledby="ask-match-heading">
      <div className="panel-heading">
        <h2 id="ask-match-heading">Ask the Match</h2>
      </div>
      <p className="ask-freshness">
        {ball ? (
          <>
            {status === 'live' ? 'Scoreboard updated' : 'Last known ball'}{' '}
            <time dateTime={ball.occurredAt}>
              {new Date(ball.occurredAt).toISOString().slice(11, 19)} UTC
            </time>
          </>
        ) : (
          'Waiting for match data'
        )}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (question.trim() && !ask.isPending && !voice.active && status !== 'offline')
            ask.mutate(question.trim());
        }}
      >
        <label htmlFor="match-question">Question about this match</label>
        <textarea
          id="match-question"
          rows={2}
          maxLength={300}
          value={question}
          placeholder="Ask about the score, an over or a player"
          onChange={(event) => {
            setQuestion(event.target.value);
            ask.reset();
          }}
          disabled={ask.isPending || voice.active}
        />
        <VoiceControls voice={voice} disabled={ask.isPending || status === 'offline'} />
        <div className="suggestions" aria-label="Suggested questions">
          {suggestions.map(([label, text]) => (
            <button
              type="button"
              disabled={ask.isPending || voice.active}
              key={label}
              onClick={() => {
                setQuestion(text);
                ask.reset();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="submit"
          className="button primary"
          disabled={!question.trim() || ask.isPending || voice.active || status === 'offline'}
        >
          {ask.isPending ? 'Checking match data…' : 'Ask'}
        </button>
      </form>
      {status === 'offline' && <p className="empty-copy">Reconnect to ask another question.</p>}
      {ask.isError && (
        <p role="alert" className="inline-error">
          {error instanceof ApiRequestError
            ? error.message
            : 'Could not reach Ask the Match. Try asking again.'}
          {error instanceof ApiRequestError &&
            error.retryAfter > 0 &&
            ` Retry in ${error.retryAfter} seconds.`}
        </p>
      )}
      {ask.isSuccess && (
        <div className="ask-answer">
          <p role="status">{ask.data.answer}</p>
          <SpeakAnswer key={ask.data.answer} text={ask.data.answer} />
        </div>
      )}
    </section>
  );
}
