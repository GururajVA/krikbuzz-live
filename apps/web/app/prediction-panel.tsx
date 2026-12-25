'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  leaderboardResponseSchema,
  predictionBucketSchema,
  predictionResponseSchema,
  predictionWindowsResponseSchema,
  type BallEvent,
  type PredictionBucket,
  type PredictionWindowView,
} from '@krikbuzz/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAuth } from './auth/auth-session';

async function requestJson(url: string, options: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data: unknown = await response.json();
  if (!response.ok) {
    const parsed = data as { error?: { message?: string } } | null;
    throw new Error(parsed?.error?.message ?? 'The prediction service is unavailable.');
  }
  return data;
}

export function usePredictionRefresh(
  matchId: string,
  ball: BallEvent | null,
  revision: number,
  connectionEpoch: number,
) {
  const query = useQueryClient();
  const windowKey = ball
    ? `${ball.inningsId}/${ball.delivery.over}/${ball.scorecard.endReason ?? 'live'}`
    : 'initial';
  const cycleKey = ball?.cycleId;
  useEffect(() => {
    void query.invalidateQueries({ queryKey: ['prediction-windows', matchId] });
  }, [query, matchId, windowKey, revision, connectionEpoch]);
  useEffect(() => {
    void query.invalidateQueries({ queryKey: ['leaderboard', matchId] });
  }, [query, matchId, cycleKey, revision, connectionEpoch]);
}

export function PredictionPanel({ matchId }: { matchId: string }) {
  const session = useAuth((state) => state.session);
  const query = useQueryClient();
  const endpoint = `/api/matches/${encodeURIComponent(matchId)}/predictions`;
  const key = ['prediction-windows', matchId, session?.user.id ?? null];
  const [selected, select] = useState('');
  const [choice, setChoice] = useState<{ windowId: string; bucket: PredictionBucket }>();
  const windows = useQuery({
    queryKey: key,
    retry: false,
    queryFn: async ({ signal }) =>
      predictionWindowsResponseSchema.parse(
        await requestJson(endpoint, {
          signal,
          ...(session ? { headers: { Authorization: `Bearer ${session.token}` } } : {}),
        }),
      ),
  });
  const submit = useMutation({
    mutationFn: async ({
      window,
      bucket,
    }: {
      window: PredictionWindowView;
      bucket: PredictionBucket;
    }) => {
      if (!session) throw new Error('Log in to make a prediction.');
      return predictionResponseSchema.parse(
        await requestJson(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
            'If-Match': `"${window.id}"`,
          },
          body: JSON.stringify({ innings: window.innings, over: window.over, bucket }),
        }),
      );
    },
    onSettled: () => {
      void query.invalidateQueries({ queryKey: key });
    },
  });
  const active =
    windows.data?.windows.find(({ id }) => id === selected) ?? windows.data?.windows[0];
  const saved =
    windows.data?.picks.find(({ window }) => window.id === active?.id) ??
    (submit.data?.prediction.window.id === active?.id ? submit.data?.prediction : undefined);
  const bucket = active && choice?.windowId === active.id ? choice.bucket : undefined;

  function label(window: PredictionWindowView) {
    const cycle = window.cycle === windows.data?.cycle ? '' : 'Next match · ';
    return `${cycle}Innings ${window.innings} · Over ${window.over}`;
  }

  return (
    <section className="prediction-card" aria-labelledby="predictions-heading">
      <h3 id="predictions-heading">Over predictions</h3>
      {windows.isPending && <p role="status">Checking eligible overs…</p>}
      {windows.isError && (
        <p role="alert">
          {windows.error.message}{' '}
          <button type="button" onClick={() => void windows.refetch()}>
            Retry
          </button>
        </p>
      )}
      {windows.isSuccess && !active && (
        <p role="status">No over is open for predictions right now.</p>
      )}
      {active && (
        <>
          <label className="prediction-target">
            <span>Eligible over</span>
            <select
              value={active.id}
              disabled={submit.isPending}
              onChange={(event) => {
                select(event.target.value);
                submit.reset();
              }}
            >
              {windows.data?.windows.map((window) => (
                <option key={window.id} value={window.id}>
                  {label(window)}
                </option>
              ))}
            </select>
          </label>
          <p className="prediction-detail">
            {saved ? `Submitted · ${saved.bucket} runs` : 'Open until the first delivery'}
          </p>
          {!session && (
            <p>
              <Link href="/login">Log in</Link> to make a prediction.
            </p>
          )}
          {session?.user.role === 'admin' && <p>Fan accounts can make predictions.</p>}
          {session?.user.role === 'fan' && !saved && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (bucket && !submit.isPending) submit.mutate({ window: active, bucket });
              }}
            >
              <fieldset disabled={submit.isPending}>
                <legend>Total runs in the over</legend>
                <div className="prediction-options">
                  {predictionBucketSchema.options.map((option) => (
                    <label key={option}>
                      <input
                        type="radio"
                        name="bucket"
                        value={option}
                        checked={bucket === option}
                        onChange={() => setChoice({ windowId: active.id, bucket: option })}
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <button type="submit" disabled={!bucket || submit.isPending}>
                {submit.isPending ? 'Submitting…' : 'Predict'}
              </button>
            </form>
          )}
        </>
      )}
      {submit.isError && <p role="alert">{submit.error.message}</p>}
      {submit.isSuccess && <p role="status">Prediction accepted.</p>}
      {!!windows.data?.picks.length && (
        <details className="prediction-history">
          <summary>Your recent predictions</summary>
          <ul>
            {windows.data.picks.map((pick) => (
              <li key={pick.id}>
                Match {pick.window.cycle} · Innings {pick.window.innings} · Over {pick.window.over}{' '}
                · {pick.bucket} runs ·{' '}
                {pick.points !== null
                  ? `${pick.points} points`
                  : pick.window.status === 'void' || pick.window.status === 'cancel_pending'
                    ? 'Cancelled'
                    : pick.window.status === 'open'
                      ? 'Submitted'
                      : 'Locked · awaiting result'}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function Leaderboard({ matchId }: { matchId: string }) {
  const board = useQuery({
    queryKey: ['leaderboard', matchId],
    retry: false,
    queryFn: async ({ signal }) =>
      leaderboardResponseSchema.parse(
        await requestJson(`/api/matches/${encodeURIComponent(matchId)}/leaderboard`, { signal }),
      ),
  });
  return (
    <section className="prediction-card leaderboard-card" aria-labelledby="leaderboard-heading">
      <h2 id="leaderboard-heading">Leaderboard</h2>
      {board.data?.cycle && <p className="prediction-detail">Match {board.data.cycle}</p>}
      {board.isPending && <p role="status">Loading standings…</p>}
      {board.isError && (
        <p role="alert">
          {board.error.message}{' '}
          <button type="button" onClick={() => void board.refetch()}>
            Retry
          </button>
        </p>
      )}
      {board.isSuccess && !board.data.leaderboard.length && <p>No predictions have settled yet.</p>}
      {!!board.data?.leaderboard.length && (
        <div className="score-tables">
          <table aria-label="Prediction standings">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Fan</th>
                <th scope="col">Points</th>
                <th scope="col">Correct / settled</th>
                <th scope="col">Accuracy</th>
              </tr>
            </thead>
            <tbody>
              {board.data.leaderboard.map((entry) => (
                <tr key={entry.userId}>
                  <td>{entry.rank}</td>
                  <th scope="row">{entry.name}</th>
                  <td>{entry.points}</td>
                  <td>
                    {entry.correctPredictions}/{entry.settledPredictions}
                  </td>
                  <td>{entry.accuracy}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
