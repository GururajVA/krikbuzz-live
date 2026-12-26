import { DEMO_MATCH_PUBLIC_ID, matchesResponseSchema, type MatchFeed } from '@krikbuzz/shared';

// The standalone offline shell reads only this versioned, public record.
const storageKey = 'krikbuzz:public-scores:v1';

function readPublicScores(): MatchFeed[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    const parsed = matchesResponseSchema.safeParse({ matches: list });
    return parsed.success ? parsed.data.matches : [];
  } catch {
    return [];
  }
}

export function readPublicScore(matchId = DEMO_MATCH_PUBLIC_ID) {
  return readPublicScores().find(({ id }) => id === matchId) ?? null;
}

export function savePublicScore(match: MatchFeed) {
  if (!match.latestBall || match.latestBall.matchId !== match.id) return;
  const scores = readPublicScores();
  const previous = scores.find((item) => item.id === match.id);
  if ((previous?.latestBall?.seq ?? 0) >= match.latestBall.seq) return;
  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify(
        [
          {
            id: match.id,
            teams: match.teams,
            cycleId: match.latestBall.cycleId,
            latestBall: match.latestBall,
            nextDeliveryAt: null,
          },
          ...scores.filter(({ id }) => id !== match.id),
        ].slice(0, 6),
      ),
    );
  } catch {
    // Private browsing or storage quotas must not affect live scoring.
  }
}

export function discardPublicScore(matchId: string, committedHead: number) {
  const scores = readPublicScores();
  if (
    !scores.some(({ id, latestBall }) => id === matchId && (latestBall?.seq ?? 0) > committedHead)
  )
    return;
  try {
    localStorage.setItem(storageKey, JSON.stringify(scores.filter(({ id }) => id !== matchId)));
  } catch {
    // Ignore inaccessible browser storage.
  }
}
