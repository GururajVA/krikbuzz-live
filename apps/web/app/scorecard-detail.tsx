'use client';

import { formatOvers, runRate, type BallEvent, type MatchFeed } from '@krikbuzz/shared';
import { useId, useRef, useState } from 'react';
import { useInningsDeliveries } from './ball-history';
import { displayRate, teamName } from './match-display';
import { PanelError, PanelSkeleton } from './panel-state';

export function ScorecardDetail({
  match,
  ball,
  deliveries,
  historyFailed,
  retryHistory,
}: {
  match: MatchFeed;
  ball: BallEvent | null;
  deliveries: BallEvent[];
  historyFailed: boolean;
  retryHistory: () => void;
}) {
  const tabsId = useId();
  const refs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const [selected, select] = useState<{ cycle: string; innings: number }>();
  const previous = deliveries.find((event) => event.innings.number === 1);
  const actualPrevious =
    ball?.innings.number === 2 && previous?.scorecard.endReason ? previous : null;
  const selection = selected?.cycle === ball?.cycleId ? selected?.innings : ball?.innings.number;
  const shown = ball?.innings.number === 2 && selection === 1 ? actualPrevious : ball;
  const archive = useInningsDeliveries(match.id, shown && shown !== ball ? shown : null, [], true);
  const archiveSelected = shown !== ball && shown !== null;
  const events = archiveSelected ? archive.deliveries : deliveries;
  const available = ball ? (ball.innings.number === 2 ? [1, 2] : [1]) : [];
  function choose(number: number) {
    if (ball) select({ cycle: ball.cycleId, innings: number });
  }

  return (
    <section id="scorecard" className="panel scorecard-detail" aria-labelledby="detail-heading">
      <div className="panel-heading">
        <h2 id="detail-heading">Scorecard</h2>
      </div>
      {!ball && <p className="empty-copy">The scorecard opens with the first delivery.</p>}
      {!!available.length && (
        <div className="innings-tabs" role="tablist" aria-label="Innings">
          {available.map((number, index) => (
            <button
              key={number}
              type="button"
              role="tab"
              ref={(node) => {
                if (node) refs.current.set(number, node);
                else refs.current.delete(number);
              }}
              id={`${tabsId}-tab-${number}`}
              aria-controls={`${tabsId}-panel`}
              aria-selected={selection === number}
              tabIndex={selection === number ? 0 : -1}
              onClick={() => choose(number)}
              onKeyDown={(event) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const next =
                  event.key === 'Home'
                    ? available[0]
                    : event.key === 'End'
                      ? available.at(-1)
                      : available[
                          (index + (event.key === 'ArrowLeft' ? available.length - 1 : 1)) %
                            available.length
                        ];
                if (next !== undefined) {
                  choose(next);
                  refs.current.get(next)?.focus();
                }
              }}
            >
              Innings {number}
            </button>
          ))}
        </div>
      )}
      {ball && (
        <div
          className="innings-panel"
          id={`${tabsId}-panel`}
          role="tabpanel"
          aria-labelledby={`${tabsId}-tab-${selection}`}
          tabIndex={0}
        >
          {shown ? (
            <>
              <p className="innings-total">
                <strong>{teamName(match, shown.innings.battingSide)}</strong> {shown.innings.runs}/
                {shown.innings.wickets} <span>({shown.innings.overs} overs)</span>
              </p>
              <InningsTables key={shown.inningsId} event={shown} />
              <OverChart
                event={shown}
                deliveries={events}
                failed={archiveSelected ? archive.history.isError : historyFailed}
                retry={archiveSelected ? () => void archive.history.refetch() : retryHistory}
              />
            </>
          ) : historyFailed ? (
            <PanelError message="Could not load the first innings." retry={retryHistory} />
          ) : (
            <PanelSkeleton label="Loading the first innings" />
          )}
        </div>
      )}
    </section>
  );
}

function InningsTables({ event }: { event: BallEvent }) {
  const score = event.scorecard;
  const appeared = new Set(score.partnerships.flatMap(({ batterIds }) => batterIds));
  const batters = score.batters.filter(({ id }) => appeared.has(id));
  const bowlers = score.bowlers.filter(
    (bowler) =>
      bowler.legalBalls || bowler.runs || bowler.wickets || bowler.id === event.delivery.bowlerId,
  );
  const { wides, noBalls, byes, legByes } = score.extras;
  const batterName = (id: string) =>
    score.batters.find((batter) => batter.id === id)?.name ?? 'Batter';
  return (
    <>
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
            {batters.map((batter) => (
              <tr key={batter.id}>
                <th scope="row">
                  {batter.name}
                  {batter.id === score.strikerId && (
                    <span className="strike-mark" title="On strike">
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
                <td>{displayRate(batter.balls ? (batter.runs * 100) / batter.balls : null)}</td>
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
            {bowlers.map((bowler) => (
              <tr key={bowler.id}>
                <th scope="row">{bowler.name}</th>
                <td>{formatOvers(bowler.legalBalls)}</td>
                <td>{bowler.runs}</td>
                <td>{bowler.wickets}</td>
                <td>{displayRate(runRate(bowler.runs, bowler.legalBalls))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="detail-extras">
        <h3>
          Extras <span>{wides + noBalls + byes + legByes}</span>
        </h3>
        <dl>
          {(
            [
              ['Wides', wides],
              ['No-balls', noBalls],
              ['Byes', byes],
              ['Leg byes', legByes],
            ] as const
          ).map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{count}</dd>
            </div>
          ))}
        </dl>
      </div>
      <details className="score-partnerships">
        <summary>Partnerships</summary>
        <ul>
          {score.partnerships.map((partnership, index) => (
            <li key={`${index}-${partnership.batterIds.join('/')}`}>
              <span>{partnership.batterIds.map(batterName).join(' & ')}</span>
              <strong>
                {partnership.runs} runs <small>({partnership.legalBalls} balls)</small>
              </strong>
            </li>
          ))}
        </ul>
      </details>
    </>
  );
}

function OverChart({
  event,
  deliveries,
  failed,
  retry,
}: {
  event: BallEvent;
  deliveries: BallEvent[];
  failed: boolean;
  retry: () => void;
}) {
  const attempts = deliveries.filter(
    (delivery) => delivery.inningsId === event.inningsId && delivery.seq <= event.seq,
  );
  const overs = new Map<number, { runs: number; wickets: number; legal: number }>();
  for (const { delivery } of attempts) {
    const over = overs.get(delivery.over) ?? { runs: 0, wickets: 0, legal: 0 };
    over.runs += delivery.runs;
    over.wickets += Number(delivery.dismissal !== null);
    over.legal += Number(delivery.kind === 'legal');
    overs.set(delivery.over, over);
  }
  const ordered = [...overs].sort(([a], [b]) => a - b);
  const max = Math.max(1, ...ordered.map(([, over]) => over.runs));
  return (
    <section className="over-chart" aria-label="Runs by over">
      <div className="panel-heading compact">
        <h3>Runs by over</h3>
        <span>Includes extras</span>
      </div>
      {attempts.length !== event.delivery.attempt ? (
        failed ? (
          <PanelError message="The over history is unavailable." retry={retry} />
        ) : (
          <PanelSkeleton label="Loading over history" rows={2} />
        )
      ) : (
        <>
          <ol className="over-bars" aria-hidden="true">
            {ordered.map(([number, over]) => (
              <li key={number} title={`Over ${number}: ${over.runs} runs, ${over.wickets} wickets`}>
                <div className="over-column">
                  <span
                    data-wicket={over.wickets > 0}
                    data-partial={over.legal < 6}
                    style={{ height: `${Math.max(2, (over.runs / max) * 100)}%` }}
                  />
                </div>
                <small>{number}</small>
              </li>
            ))}
          </ol>
          <details className="chart-values">
            <summary>View over totals</summary>
            <table>
              <caption className="sr-only">Over totals</caption>
              <thead>
                <tr>
                  <th scope="col">Over</th>
                  <th scope="col">Runs</th>
                  <th scope="col">Wickets</th>
                  <th scope="col">Legal balls</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map(([number, over]) => (
                  <tr key={number}>
                    <th scope="row">{number}</th>
                    <td>{over.runs}</td>
                    <td>{over.wickets}</td>
                    <td>{over.legal}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
