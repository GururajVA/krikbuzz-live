'use client';

import { useQuery } from '@tanstack/react-query';
import { ballHistoryResponseSchema, type BallEvent } from '@krikbuzz/shared';
import { useMemo } from 'react';
import { matchEndpoint, requestApi } from './api-client';

export function useInningsDeliveries(
  matchId: string,
  ball: BallEvent | null,
  live: BallEvent[],
  readPrevious = false,
  enabled = true,
) {
  const inningsStart = ball ? ball.seq - ball.delivery.attempt : 0;
  const since =
    ball?.innings.number === 2 && !readPrevious ? Math.max(0, inningsStart - 1) : inningsStart;
  const history = useQuery({
    queryKey: ['ball-history', matchId, since],
    queryFn: ({ signal }) =>
      requestApi(`${matchEndpoint(matchId)}/balls?since=${since}`, ballHistoryResponseSchema, {
        signal,
      }),
    enabled: enabled && ball !== null,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const deliveries = useMemo(() => {
    if (!enabled || !ball) return [];
    const bySeq = new Map<number, BallEvent>();
    for (const event of [...(history.data?.balls ?? []), ...live, ball]) {
      if (event.cycleId === ball.cycleId && event.seq <= ball.seq) bySeq.set(event.seq, event);
    }
    return [...bySeq.values()].sort((first, second) => second.seq - first.seq);
  }, [ball, enabled, history.data, live]);
  return { history, deliveries };
}
