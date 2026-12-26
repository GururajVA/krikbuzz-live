import { type BallEvent, type BallFacts, type MatchFeed, type TeamSide } from '@krikbuzz/shared';

export const teamName = (match: MatchFeed, side: TeamSide) =>
  match.teams.find((team) => team.side === side)?.name ??
  (side === 'HOME' ? 'Home team' : 'Away team');

export function teamCode(name: string) {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return name.slice(0, 3).toUpperCase();
  return (
    parts.length === 2
      ? `${parts[0]?.slice(0, 2) ?? ''}${parts[1]?.[0] ?? ''}`
      : parts
          .map((part) => part[0])
          .join('')
          .slice(0, 3)
  ).toUpperCase();
}

export const displayRate = (value: number | null) => (value === null ? '—' : value.toFixed(2));

export function ballLabel(ball: BallFacts) {
  if (ball.dismissal) return ball.runs ? `${ball.runs}+W` : 'W';
  if (ball.kind === 'wide') return ball.runs > 1 ? `${ball.runs}Wd` : 'Wd';
  if (ball.kind === 'no_ball') return ball.runs > 1 ? `${ball.runs}Nb` : 'Nb';
  return ball.runs === 0 ? '•' : String(ball.runs);
}

export function ballDescription(ball: BallFacts) {
  const runs = `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`;
  if (ball.dismissal) return `Wicket · ${runs}`;
  if (ball.kind === 'wide') return `Wide · ${runs}`;
  if (ball.kind === 'no_ball') return `No-ball · ${runs}`;
  if (ball.boundary) return ball.boundary === 4 ? 'Four' : 'Six';
  return ball.runs ? runs : 'Dot ball';
}

export function ballPosition(ball: BallEvent) {
  // A wide or no-ball keeps the legal-ball position. Append a marker in its visible label.
  return `${ball.delivery.over - 1}.${ball.delivery.legalBallInOver}${ball.delivery.kind === 'legal' ? '' : '·'}`;
}

export function resultLabel(match: MatchFeed, ball: BallEvent) {
  const result = ball.result;
  if (!result) return null;
  if (result.kind === 'tie') return 'Match tied';
  return `${teamName(match, result.winner)} won by ${result.margin} ${result.margin === 1 ? result.kind.slice(0, -1) : result.kind}`;
}
