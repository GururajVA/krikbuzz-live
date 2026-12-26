'use client';

import { useQuery } from '@tanstack/react-query';
import { DEMO_MATCH_PUBLIC_ID, type MatchFeed } from '@krikbuzz/shared';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { matchesQuery } from './api-client';
import { useInningsDeliveries } from './ball-history';
import { FanChat } from './fan-chat';
import { teamCode, teamName } from './match-display';
import {
  AskMatch,
  CommentaryTimeline,
  InningsHighlights,
  useIntelligence,
} from './match-intelligence';
import { PanelError, PanelSkeleton } from './panel-state';
import { Leaderboard, PredictionPanel, usePredictionRefresh } from './prediction-panel';
import { AtTheCrease, ScoreHero } from './score-hero';
import { discardPublicScore, readPublicScore, savePublicScore } from './public-score-cache';
import { useMatchStream } from './use-match-stream';

const ScorecardDetail = dynamic(
  () => import('./scorecard-detail').then((module) => module.ScorecardDetail),
  { loading: () => <PanelSkeleton label="Loading detailed scorecard" rows={5} /> },
);
const WicketAlerts = dynamic(
  () => import('./wicket-alerts').then((module) => module.WicketAlerts),
  { loading: () => <PanelSkeleton label="Loading wicket alerts" rows={2} /> },
);

export const matchViews = [
  ['', 'Overview'],
  ['scorecard', 'Scorecard'],
  ['predictions', 'Predictions'],
  ['leaderboard', 'Leaderboard'],
  ['chat', 'Fan chat'],
  ['ask', 'Ask'],
] as const;

function LiveMatch({
  match,
  initialBall,
  wsOrigin,
}: {
  match: MatchFeed;
  initialBall: MatchFeed['latestBall'];
  wsOrigin?: string | undefined;
}) {
  const pathname = usePathname();
  const base = `/matches/${encodeURIComponent(match.id)}`;
  const view = pathname.startsWith(`${base}/`) ? pathname.slice(base.length + 1) : '';
  const {
    ball,
    status,
    deliveries: live,
    predictionRevision,
    lastSettlement,
    connectionEpoch,
    chat,
    intelligence,
  } = useMatchStream(match.id, initialBall, wsOrigin);
  const cycleId = ball?.cycleId ?? match.cycleId;
  const showBallHistory = view !== 'predictions';
  const archive = useInningsDeliveries(match.id, ball, live, false, showBallHistory);
  const editorial = useIntelligence(
    match.id,
    cycleId,
    intelligence,
    connectionEpoch,
    showBallHistory,
  );
  const hero = useRef<HTMLDivElement>(null);
  const [belowScore, setBelowScore] = useState(false);
  usePredictionRefresh(match.id, ball, predictionRevision, connectionEpoch);

  useEffect(() => savePublicScore({ ...match, latestBall: ball }), [match, ball]);

  useEffect(() => {
    const element = hero.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      setBelowScore(!!entry && !entry.isIntersecting && entry.boundingClientRect.bottom <= 0);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const commentary = (
    <CommentaryTimeline
      deliveries={archive.deliveries}
      cycleId={cycleId}
      intelligence={editorial}
      historyPending={archive.history.isLoading}
      historyFailed={archive.history.isError}
      retryHistory={() => void archive.history.refetch()}
    />
  );
  const detail = (
    <ScorecardDetail
      match={match}
      ball={ball}
      deliveries={archive.deliveries}
      historyFailed={archive.history.isError}
      retryHistory={() => void archive.history.refetch()}
    />
  );
  const highlights = <InningsHighlights intelligence={editorial} cycleId={cycleId} />;
  const predict = <PredictionPanel matchId={match.id} settlement={lastSettlement} />;
  const leaderboard = <Leaderboard matchId={match.id} />;
  const fanChat = (
    <FanChat matchId={match.id} live={chat} status={status} connectionEpoch={connectionEpoch} />
  );
  const ask = <AskMatch matchId={match.id} ball={ball} status={status} />;

  return (
    <>
      <div className="page-heading">
        <div>
          <Link className="back-link" href="/matches">
            All matches <span aria-hidden="true">↗</span>
          </Link>
          <h1>Match centre</h1>
        </div>
        <span className="match-identifier">
          <span className="match-id-dot" />
          {match.id === DEMO_MATCH_PUBLIC_ID ? 'Simulated T20' : `Match ${match.id}`}
        </span>
      </div>
      <div ref={hero}>
        <ScoreHero match={match} ball={ball} status={status} />
      </div>
      <div className="match-navigation">
        {belowScore && ball && (
          <div className="compact-score">
            <strong>
              {teamCode(teamName(match, ball.innings.battingSide))} {ball.innings.runs}/
              {ball.innings.wickets}
            </strong>
            <span>{ball.innings.overs} ov</span>
            {status !== 'live' && (
              <small>{status === 'offline' ? 'Offline' : 'Reconnecting'}</small>
            )}
            <button type="button" onClick={() => hero.current?.scrollIntoView({ block: 'start' })}>
              Score ↑
            </button>
          </div>
        )}
        <nav aria-label="Match views">
          {matchViews.map(([key, label]) => (
            <Link
              key={key}
              href={key ? `${base}/${key}` : base}
              aria-current={view === key ? 'page' : undefined}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>
      {view === '' ? (
        <div className="broadcast-grid">
          <div className="broadcast-main">
            <AtTheCrease ball={ball} />
            {commentary}
            {detail}
            {highlights}
          </div>
          <aside className="broadcast-rail" aria-label="Match engagement">
            {predict}
            {leaderboard}
            {fanChat}
            {ask}
            <WicketAlerts matchId={match.id} />
          </aside>
        </div>
      ) : view === 'scorecard' ? (
        <div className="broadcast-grid">
          <div className="broadcast-main">
            {detail}
            {highlights}
          </div>
          <aside className="broadcast-rail" aria-label="Match activity">
            <AtTheCrease ball={ball} />
            {commentary}
          </aside>
        </div>
      ) : view === 'predictions' ? (
        <div className="broadcast-grid equal">
          <div className="broadcast-main">{predict}</div>
          <aside className="broadcast-rail" aria-label="Standings">
            {leaderboard}
          </aside>
        </div>
      ) : (
        <div className="broadcast-grid">
          <div className="broadcast-main">
            {view === 'chat' ? fanChat : view === 'ask' ? ask : leaderboard}
          </div>
          <aside className="broadcast-rail" aria-label="Match activity">
            {view === 'leaderboard' ? predict : commentary}
          </aside>
        </div>
      )}
    </>
  );
}

export function MatchScoreboard({ id, wsOrigin }: { id?: string; wsOrigin?: string | undefined }) {
  const query = useQuery({ ...matchesQuery, refetchOnWindowFocus: false, networkMode: 'always' });
  const cache = useQuery({
    queryKey: ['public-score-bootstrap', id ?? DEMO_MATCH_PUBLIC_ID],
    queryFn: async () => readPublicScore(id),
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const matches = query.data?.matches ?? [];
  const fresh = id
    ? matches.find((item) => item.id === id)
    : (matches.find((item) => item.id === DEMO_MATCH_PUBLIC_ID) ?? matches[0]);
  const saved = cache.data;
  const head = fresh?.latestBall?.seq ?? 0;
  const savedBall = saved?.latestBall;
  const usable = savedBall && saved.id === fresh?.id && savedBall.seq <= head ? savedBall : null;
  const match = fresh ?? (!query.data && query.isError ? saved : undefined);
  useEffect(() => {
    if (fresh && saved?.id === fresh.id && savedBall && savedBall.seq > head)
      discardPublicScore(fresh.id, head);
  }, [fresh, saved, savedBall, head]);
  if (!match || cache.isPending)
    return (
      <div className="page-width">
        <div className="page-heading">
          <h1>Match centre</h1>
        </div>
        {query.isPending || cache.isPending ? (
          <div className="panel">
            <PanelSkeleton label="Loading match score" rows={5} />
          </div>
        ) : query.isError ? (
          <PanelError message="The score feed is unavailable." retry={() => void query.refetch()} />
        ) : (
          <p className="panel empty-copy">
            No match is available here. <Link href="/matches">Browse matches</Link>
          </p>
        )}
      </div>
    );
  return (
    <div className="page-width">
      <LiveMatch
        key={match.id}
        match={match}
        initialBall={usable ?? match.latestBall}
        wsOrigin={wsOrigin}
      />
    </div>
  );
}
