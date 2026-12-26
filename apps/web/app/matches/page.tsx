'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { matchesQuery } from '../api-client';
import { resultLabel } from '../match-display';
import { PanelError, PanelSkeleton } from '../panel-state';
import { TeamMark } from '../score-hero';

export default function MatchesPage() {
  const query = useQuery({ ...matchesQuery, refetchInterval: 5_000 });
  const [search, setSearch] = useState('');
  const fixtures = query.data?.matches ?? [];
  const shown = fixtures.filter(
    (match) =>
      match.teams.some(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase())) ||
      match.id.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="page-width discovery-page">
      <div className="page-heading">
        <h1>Matches</h1>
      </div>
      <div className="discovery-toolbar">
        <label htmlFor="match-search">Find a match</label>
        <input
          id="match-search"
          type="search"
          placeholder="Search by team"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {query.isPending && (
        <div className="panel">
          <PanelSkeleton label="Loading matches" />
        </div>
      )}
      {query.isError && (
        <PanelError message="Matches could not be loaded." retry={() => void query.refetch()} />
      )}
      {query.isSuccess && !shown.length && (
        <p className="panel empty-copy">
          {fixtures.length ? 'No matches fit that search.' : 'No matches are scheduled yet.'}
        </p>
      )}
      <ul className="fixture-grid">
        {shown.map((match) => {
          const ball = match.latestBall;
          return (
            <li key={match.id} className="fixture-card">
              <Link href={`/matches/${encodeURIComponent(match.id)}`}>
                <div className="fixture-status">
                  <span>T20 simulation</span>
                  <span>{ball?.result ? 'Complete' : ball ? 'Latest score' : 'Awaiting play'}</span>
                </div>
                {match.teams.map((team) => {
                  const total =
                    ball?.innings.battingSide === team.side
                      ? ball.innings
                      : ball?.firstInnings?.battingSide === team.side
                        ? ball.firstInnings
                        : null;
                  return (
                    <div key={team.id} className="fixture-team">
                      <TeamMark name={team.name} side={team.side} />
                      <strong>{team.name}</strong>
                      <b>{total ? `${total.runs}/${total.wickets}` : '—'}</b>
                    </div>
                  );
                })}
                {ball && (
                  <p>
                    {resultLabel(match, ball) ??
                      `Innings ${ball.innings.number} · ${ball.innings.overs} overs`}
                  </p>
                )}
                <span className="fixture-action">
                  Open match centre <span aria-hidden="true">→</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
