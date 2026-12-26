'use client';

import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  DEMO_MATCH_PUBLIC_ID,
  INNINGS_BALL_LIMIT,
  formatOvers,
  matchesResponseSchema,
  runRate,
  type BallFacts,
  type MatchFeed,
  type TeamSide,
} from '@krikbuzz/shared';
import { useState } from 'react';
import { FanChat } from './fan-chat';
import { MatchIntelligence } from './match-intelligence';
import { Leaderboard, PredictionPanel, usePredictionRefresh } from './prediction-panel';
import { useMatchStream, type StreamStatus } from './use-match-stream';

const rate = (value: number | null) => (value === null ? '—' : value.toFixed(2));

function deliveryLabel(ball: BallFacts): string {
  const extras = ball.extras;
  if (extras.wides) return `${extras.wides}wd`;
  if (extras.noBalls) return `${ball.runs}nb`;
  if (extras.byes) return `${extras.byes}b`;
  if (extras.legByes) return `${extras.legByes}lb`;
  return ball.runs === 0 ? '·' : String(ball.runs);
}

const connectionLabel: Record<StreamStatus, string> = {
  connecting: 'Connecting to live score',
  live: 'Simulated live',
  reconnecting: 'Reconnecting to live score',
  offline: 'Offline · last known score',
};

function Scorecard({ match, status }: { match: MatchFeed; status: StreamStatus }) {
  const ball = match.latestBall;
  const team = (side: TeamSide) =>
    match.teams.find((candidate) => candidate.side === side)?.name ?? side;
  if (!ball)
    return (
      <div className="score-empty">
        <h2>{match.teams.map(({ name }) => name).join(' vs ') || 'Demo match'}</h2>
        <p role="status">
          {status === 'live' ? 'Waiting for the first delivery.' : connectionLabel[status]}
        </p>
        <PredictionPanel matchId={match.id} />
      </div>
    );

  const { innings, scorecard, result, firstInnings } = ball;
  const batting = team(innings.battingSide);
  const remainingBalls = INNINGS_BALL_LIMIT - innings.legalBalls;
  const resultText =
    result?.kind === 'tie'
      ? 'Match tied'
      : result
        ? `${team(result.winner)} won by ${result.margin} ${result.margin === 1 ? result.kind.slice(0, -1) : result.kind}`
        : null;
  const batterName = (id: string) =>
    scorecard.batters.find((batter) => batter.id === id)?.name ?? '';
  const appeared = new Set(scorecard.partnerships.flatMap(({ batterIds }) => batterIds));
  const activeBatters = scorecard.batters.filter((batter) => appeared.has(batter.id));
  const activeBowlers = scorecard.bowlers.filter(
    (bowler) =>
      bowler.legalBalls > 0 ||
      bowler.runs > 0 ||
      bowler.wickets > 0 ||
      bowler.id === ball.delivery.bowlerId,
  );
  const { wides, noBalls, byes, legByes } = scorecard.extras;

  return (
    <section aria-label="Live scoreboard" className="scorecard" data-sequence={ball.seq}>
      <div className="score-heading">
        <div>
          <p className="score-status" data-stale={status !== 'live'} role="status">
            {status === 'live' && result ? 'Match complete' : connectionLabel[status]}
          </p>
          <h2>{batting}</h2>
        </div>
        <div className="score-total">
          <strong>
            {innings.runs}/{innings.wickets}
          </strong>
          <span>{innings.overs} overs</span>
        </div>
      </div>
      {firstInnings && (
        <p className="score-context">
          {team(firstInnings.battingSide)} {firstInnings.runs}/{firstInnings.wickets} (
          {firstInnings.overs})
        </p>
      )}
      {resultText && <p className="score-result">{resultText}</p>}
      {scorecard.target !== null && !result && (
        <p className="score-result">
          {batting} need {scorecard.target - innings.runs} from {remainingBalls} balls
        </p>
      )}
      {scorecard.target === null && scorecard.endReason && (
        <p className="score-result">Innings complete. Chase target {innings.runs + 1}.</p>
      )}
      <dl className="score-rates">
        <div>
          <dt>Run rate</dt>
          <dd>{rate(scorecard.currentRunRate)}</dd>
        </div>
        {scorecard.target !== null && (
          <div>
            <dt>Target</dt>
            <dd>{scorecard.target}</dd>
          </div>
        )}
        {scorecard.requiredRunRate !== null && (
          <div>
            <dt>Required rate</dt>
            <dd>{rate(scorecard.requiredRunRate)}</dd>
          </div>
        )}
        <div>
          <dt>Innings</dt>
          <dd>{innings.number} of 2</dd>
        </div>
      </dl>

      <PredictionPanel matchId={match.id} />

      <section aria-label="Recent deliveries" className="score-recent">
        <h3>Recent deliveries</h3>
        <ol>
          {scorecard.recent.map((delivery) => (
            <li
              key={delivery.attempt}
              aria-label={`${delivery.runs} runs${delivery.dismissal ? ', wicket' : ''}${delivery.kind === 'no_ball' ? ', no-ball' : delivery.kind === 'wide' ? ', wide' : ''}`}
              data-emphasis={
                delivery.dismissal ? 'wicket' : delivery.boundary ? 'boundary' : undefined
              }
            >
              {delivery.dismissal && delivery.runs > 0
                ? `${deliveryLabel(delivery)} + W`
                : delivery.dismissal
                  ? 'W'
                  : deliveryLabel(delivery)}
            </li>
          ))}
        </ol>
      </section>

      <div className="score-tables">
        <table>
          <caption>Batting</caption>
          <thead>
            <tr>
              <th scope="col">Batter</th>
              <th scope="col">R</th>
              <th scope="col">B</th>
              <th scope="col">4s</th>
              <th scope="col">6s</th>
              <th scope="col">SR</th>
            </tr>
          </thead>
          <tbody>
            {activeBatters.map((batter) => (
              <tr key={batter.id}>
                <th scope="row">
                  {batter.name}
                  {batter.id === scorecard.strikerId && (
                    <span title="On strike" aria-label="On strike">
                      {' '}
                      *
                    </span>
                  )}
                  {batter.dismissal && <small>{batter.dismissal.replace('_', ' ')}</small>}
                </th>
                <td>{batter.runs}</td>
                <td>{batter.balls}</td>
                <td>{batter.fours}</td>
                <td>{batter.sixes}</td>
                <td>{rate(batter.balls ? (batter.runs * 100) / batter.balls : null)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table>
          <caption>Bowling</caption>
          <thead>
            <tr>
              <th scope="col">Bowler</th>
              <th scope="col">O</th>
              <th scope="col">R</th>
              <th scope="col">W</th>
              <th scope="col">Econ</th>
            </tr>
          </thead>
          <tbody>
            {activeBowlers.map((bowler) => (
              <tr key={bowler.id}>
                <th scope="row">{bowler.name}</th>
                <td>{formatOvers(bowler.legalBalls)}</td>
                <td>{bowler.runs}</td>
                <td>{bowler.wickets}</td>
                <td>{rate(runRate(bowler.runs, bowler.legalBalls))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="score-context">
        Extras {wides + noBalls + byes + legByes} · {wides} wides, {noBalls} no-balls, {byes} byes,{' '}
        {legByes} leg byes
      </p>
      <details className="score-partnerships">
        <summary>Partnerships</summary>
        <ul>
          {scorecard.partnerships.map((partnership) => (
            <li key={partnership.batterIds.join('/')}>
              {partnership.batterIds.map(batterName).join(' & ')} · {partnership.runs} runs (
              {partnership.legalBalls} balls)
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

function LiveMatch({ match, wsOrigin }: { match: MatchFeed; wsOrigin?: string | undefined }) {
  const { ball, status, predictionRevision, connectionEpoch, chat, intelligence } = useMatchStream(
    match.id,
    match.latestBall,
    wsOrigin,
  );
  usePredictionRefresh(match.id, ball, predictionRevision, connectionEpoch);
  return (
    <div className="match-engagement">
      <Scorecard match={{ ...match, latestBall: ball }} status={status} />
      <Leaderboard matchId={match.id} />
      <MatchIntelligence
        matchId={match.id}
        cycleId={ball?.cycleId ?? match.cycleId}
        ball={ball}
        live={intelligence}
        connectionEpoch={connectionEpoch}
      />
      <FanChat matchId={match.id} live={chat} status={status} connectionEpoch={connectionEpoch} />
    </div>
  );
}

function MatchFeedContent({ wsOrigin }: { wsOrigin?: string | undefined }) {
  const query = useQuery({
    queryKey: ['matches'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/matches', { cache: 'no-store', signal });
      if (!response.ok) throw new Error('Unable to refresh the score.');
      return matchesResponseSchema.parse(await response.json());
    },
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
  });
  const match = query.data?.matches.find(({ id }) => id === DEMO_MATCH_PUBLIC_ID);
  if (query.isPending)
    return (
      <p className="score-empty" role="status">
        Loading match score…
      </p>
    );
  if (query.isError && !match)
    return (
      <div className="score-empty">
        <p role="alert">The score feed is unavailable.</p>
        <button className="recheck-button" type="button" onClick={() => void query.refetch()}>
          Retry score
        </button>
      </div>
    );
  if (!match) return <p className="score-empty">No demo match is available yet.</p>;

  return <LiveMatch key={match.id} match={match} wsOrigin={wsOrigin} />;
}

export function MatchScoreboard({ wsOrigin }: { wsOrigin?: string | undefined }) {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <MatchFeedContent wsOrigin={wsOrigin} />
    </QueryClientProvider>
  );
}
