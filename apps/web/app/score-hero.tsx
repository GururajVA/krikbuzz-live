import {
  INNINGS_BALL_LIMIT,
  type BallEvent,
  type BallFacts,
  type MatchFeed,
} from '@krikbuzz/shared';
import {
  ballDescription,
  ballLabel,
  displayRate,
  resultLabel,
  teamCode,
  teamName,
} from './match-display';
import type { StreamStatus } from './use-match-stream';

const connectionLabel: Record<StreamStatus, string> = {
  connecting: 'Connecting to live score',
  live: 'Simulated live',
  reconnecting: 'Reconnecting to live score',
  offline: 'Offline · last known score',
};

export function TeamMark({ name, side }: { name: string; side: 'HOME' | 'AWAY' }) {
  return (
    <span className="team-mark" data-side={side} aria-hidden="true">
      {teamCode(name)}
    </span>
  );
}

export function BallToken({ ball }: { ball: BallFacts }) {
  return (
    <span
      className="ball-token"
      data-outcome={ball.dismissal ? 'wicket' : ball.boundary ? 'boundary' : ball.kind}
      aria-label={ballDescription(ball)}
      title={ballDescription(ball)}
      role="img"
    >
      {ballLabel(ball)}
    </span>
  );
}

export function ScoreHero({
  match,
  ball,
  status,
}: {
  match: MatchFeed;
  ball: BallEvent | null;
  status: StreamStatus;
}) {
  const innings = ball?.innings;
  const snapshot = ball?.scorecard;
  const target = snapshot?.target ?? null;
  const remaining = innings ? INNINGS_BALL_LIMIT - innings.legalBalls : null;
  const result = ball ? resultLabel(match, ball) : null;
  const chase =
    target !== null && innings && !result
      ? `${teamName(match, innings.battingSide)} need ${Math.max(0, target - innings.runs)} from ${remaining} balls`
      : null;
  const between =
    innings && !target && snapshot?.endReason
      ? `Innings complete · Chase target ${innings.runs + 1}`
      : null;
  const featured = ball?.delivery.dismissal
    ? 'wicket'
    : ball?.delivery.boundary
      ? 'boundary'
      : undefined;
  return (
    <section aria-label="Live scoreboard" className="score-hero" data-sequence={ball?.seq ?? 0}>
      <div className="hero-score">
        <div className="status-row">
          <span
            className="live-indicator"
            data-status={status === 'live' && result ? 'complete' : status}
            role="status"
          >
            <i aria-hidden="true" />
            {status === 'live' && result ? 'Match complete' : connectionLabel[status]}
          </span>
          <span className="hero-format">
            T20 · {innings ? `Innings ${innings.number} of 2` : 'Before play'}
          </span>
        </div>
        <div className="hero-teams">
          {(['HOME', 'AWAY'] as const).map((side) => {
            const name = teamName(match, side);
            const active = innings?.battingSide === side;
            const total = active
              ? innings
              : ball?.firstInnings?.battingSide === side
                ? ball.firstInnings
                : null;
            return (
              <div className="hero-team" key={side} data-batting={active}>
                <TeamMark name={name} side={side} />
                <div className="team-title">
                  <h2>{name}</h2>
                  <span>
                    {active
                      ? 'Batting'
                      : total
                        ? 'Innings complete'
                        : innings
                          ? 'Yet to bat'
                          : side === 'HOME'
                            ? 'Home'
                            : 'Away'}
                  </span>
                </div>
                {total ? (
                  <div className="total-wrap">
                    <strong
                      className="score-number"
                      data-change={active ? featured : undefined}
                      key={`${total.runs}-${total.wickets}`}
                    >
                      {total.runs}
                      <span>/</span>
                      {total.wickets}
                    </strong>
                    <span>{total.overs} overs</span>
                  </div>
                ) : (
                  <span className="team-no-total" aria-hidden="true">
                    —
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {(result || chase || between) && (
          <p className="hero-situation">{result || chase || between}</p>
        )}
        {!ball && <p className="hero-situation">Waiting for the first delivery.</p>}
      </div>
      <div className="hero-readout">
        <dl className="hero-metrics">
          <div>
            <dt>Run rate</dt>
            <dd>{displayRate(snapshot?.currentRunRate ?? null)}</dd>
          </div>
          <div>
            <dt>Required rate</dt>
            <dd>{displayRate(snapshot?.requiredRunRate ?? null)}</dd>
          </div>
          <div>
            <dt>Target</dt>
            <dd>{target ?? '—'}</dd>
          </div>
          <div>
            <dt>Balls left</dt>
            <dd>{snapshot?.endReason ? '—' : (remaining ?? '—')}</dd>
          </div>
        </dl>
        {!!snapshot?.recent.length && (
          <section className="hero-recent" aria-label="Recent deliveries">
            <h3>Recent balls</h3>
            <ol>
              {snapshot.recent.map((delivery) => (
                <li key={delivery.attempt}>
                  <BallToken ball={delivery} />
                </li>
              ))}
            </ol>
          </section>
        )}
        {ball && status !== 'live' && (
          <p className="snapshot-note">
            Last recorded ball{' '}
            <time dateTime={ball.occurredAt}>
              {new Date(ball.occurredAt).toISOString().slice(11, 19)} UTC
            </time>
          </p>
        )}
      </div>
    </section>
  );
}

export function AtTheCrease({ ball }: { ball: BallEvent | null }) {
  const score = ball?.scorecard;
  const batters = score
    ? [score.strikerId, score.nonStrikerId].flatMap((id) =>
        score.batters.filter((batter) => batter.id === id),
      )
    : [];
  const bowler = score?.bowlers.find(({ id }) => id === ball?.delivery.bowlerId);
  return (
    <section className="panel crease-panel" aria-labelledby="crease-heading">
      <div className="panel-heading compact">
        <h2 id="crease-heading">At the crease</h2>
        {ball && <span>Innings {ball.innings.number}</span>}
      </div>
      {score && !score.endReason ? (
        <div className="crease-grid">
          {batters.map(({ id, name, runs, balls }) => (
            <div key={id}>
              <span>{id === score.strikerId ? 'On strike' : 'Non-striker'}</span>
              <strong>{name}</strong>
              <b>
                {runs} <small>({balls})</small>
              </b>
            </div>
          ))}
          {bowler && (
            <div>
              <span>Last bowler</span>
              <strong>{bowler.name}</strong>
              <b>
                {bowler.wickets}/{bowler.runs}
              </b>
            </div>
          )}
        </div>
      ) : (
        <p className="empty-copy">
          {score?.endReason ? 'The innings has ended.' : 'Players appear with the first delivery.'}
        </p>
      )}
    </section>
  );
}
