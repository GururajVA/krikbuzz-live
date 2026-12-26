'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  leaderboardResponseSchema,
  predictionBucketSchema,
  predictionPickSchema,
  predictionResponseSchema,
  predictionWindowsResponseSchema,
  type BallEvent,
  type PredictionBucket,
  type PredictionWindowView,
  type PredictionSettlementMessage,
} from '@krikbuzz/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { matchEndpoint, requestApi } from './api-client';
import { useAuth } from './auth/auth-session';
import { PanelSkeleton } from './panel-state';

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

function usePredictionWindows(matchId: string, refresh?: number) {
  const session = useAuth((state) => state.session);
  const key = ['prediction-windows', matchId, session?.user.id ?? null];
  const endpoint = `${matchEndpoint(matchId)}/predictions`;
  const windows = useQuery({
    queryKey: key,
    retry: false,
    ...(refresh ? { refetchInterval: refresh } : {}),
    queryFn: ({ signal }) =>
      requestApi(endpoint, predictionWindowsResponseSchema, {
        signal,
        ...(session ? { headers: { Authorization: `Bearer ${session.token}` } } : {}),
      }),
  });
  return { session, key, endpoint, windows };
}

export function PredictionPanel({
  matchId,
  settlement,
}: {
  matchId: string;
  settlement?: PredictionSettlementMessage | null;
}) {
  const { session, key, endpoint, windows } = usePredictionWindows(matchId);
  const query = useQueryClient();
  const [selected, select] = useState('');
  const [choice, setChoice] = useState<{ windowId: string; bucket: PredictionBucket }>();
  const submit = useMutation({
    mutationFn: async ({
      window,
      bucket,
    }: {
      window: PredictionWindowView;
      bucket: PredictionBucket;
    }) => {
      if (!session) throw new Error('Log in to make a prediction.');
      return requestApi(endpoint, predictionResponseSchema, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
          'If-Match': `"${window.id}"`,
        },
        body: JSON.stringify({ innings: window.innings, over: window.over, bucket }),
      });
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
    <section className="panel prediction-card" aria-labelledby="predictions-heading">
      <div className="panel-heading">
        <h2 id="predictions-heading">Over predictions</h2>
      </div>
      {windows.isPending && <PanelSkeleton label="Checking eligible overs" />}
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
          {!saved && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (session?.user.role === 'fan' && bucket && !submit.isPending)
                  submit.mutate({ window: active, bucket });
              }}
            >
              <fieldset disabled={session?.user.role !== 'fan' || submit.isPending}>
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
                      <small>runs</small>
                    </label>
                  ))}
                </div>
              </fieldset>
              {session?.user.role === 'fan' && (
                <button type="submit" disabled={!bucket || submit.isPending}>
                  {submit.isPending ? 'Submitting…' : 'Predict'}
                </button>
              )}
            </form>
          )}
        </>
      )}
      {submit.isError && <p role="alert">{submit.error.message}</p>}
      {submit.isSuccess && <p role="status">Prediction accepted.</p>}
      {settlement && (
        <p className="prediction-settlement" role="status">
          Match {settlement.cycle} · Innings {settlement.innings} · Over {settlement.over}{' '}
          {settlement.status === 'void' ? 'cancelled' : `settled at ${settlement.runs} runs`}
        </p>
      )}
      {!!windows.data?.picks.length && (
        <details className="prediction-history">
          <summary>Your recent predictions</summary>
          <PickHistory picks={windows.data.picks} />
        </details>
      )}
    </section>
  );
}

function PickHistory({ picks }: { picks: ReturnType<typeof predictionPickSchema.parse>[] }) {
  return (
    <ul className="pick-list">
      {picks.map((pick) => (
        <li key={pick.id}>
          <div>
            <strong>
              Innings {pick.window.innings} · Over {pick.window.over}
            </strong>
            <small>
              Match {pick.window.cycle} · {pick.bucket} runs
            </small>
          </div>
          <span data-points={pick.points ?? undefined}>
            {pick.points !== null
              ? `${pick.points === 10 ? 'Correct' : pick.points === 3 ? 'Adjacent' : 'Missed'} · ${pick.points} pts`
              : pick.window.status === 'void' || pick.window.status === 'cancel_pending'
                ? 'Cancelled'
                : pick.window.status === 'open'
                  ? 'Submitted'
                  : 'Locked · awaiting result'}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function UserPredictionHistory({ matchId }: { matchId: string }) {
  const { windows } = usePredictionWindows(matchId, 15_000);
  return (
    <section className="panel user-history" aria-labelledby="user-prediction-history">
      <div className="panel-heading">
        <h2 id="user-prediction-history">Prediction history</h2>
      </div>
      {windows.isPending && <PanelSkeleton label="Loading your predictions" />}
      {windows.isError && (
        <p role="alert">
          {windows.error.message}{' '}
          <button type="button" onClick={() => void windows.refetch()}>
            Retry
          </button>
        </p>
      )}
      {windows.isSuccess &&
        (windows.data.picks.length ? (
          <PickHistory picks={windows.data.picks} />
        ) : (
          <p className="empty-copy">
            No recent predictions.{' '}
            <Link href={`/matches/${encodeURIComponent(matchId)}/predictions`}>
              Make a prediction
            </Link>
          </p>
        ))}
    </section>
  );
}

export function Leaderboard({ matchId }: { matchId: string }) {
  const board = useQuery({
    queryKey: ['leaderboard', matchId],
    retry: false,
    queryFn: ({ signal }) =>
      requestApi(`${matchEndpoint(matchId)}/leaderboard`, leaderboardResponseSchema, { signal }),
  });
  return (
    <section className="panel leaderboard-card" aria-labelledby="leaderboard-heading">
      <div className="panel-heading">
        <h2 id="leaderboard-heading">Leaderboard</h2>
        {board.data?.cycle && <span>Match {board.data.cycle}</span>}
      </div>
      {board.isPending && <PanelSkeleton label="Loading standings" />}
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
        <div className="standings">
          <table aria-label="Prediction standings">
            <thead>
              <tr>
                <th scope="col">Rank</th>
                <th scope="col">Fan</th>
                <th scope="col">Points</th>
                <th scope="col">
                  <abbr title="Correct / settled">C/S</abbr>
                </th>
                <th scope="col">
                  <abbr title="Accuracy">Acc.</abbr>
                </th>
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
