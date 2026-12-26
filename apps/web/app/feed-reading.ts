'use client';

import { useId, useState, type UIEvent } from 'react';

// Freeze insertions ahead of the reader. Older pages can still extend the list below them.
export function useFeedReading<T extends { seq: number }>(entries: T[]) {
  const viewportId = useId();
  const [anchor, setAnchor] = useState<T[] | null>(null);
  const boundary = anchor?.[0]?.seq;
  const newCount =
    boundary === undefined ? 0 : entries.filter((item) => item.seq > boundary).length;
  const visible = new Map((anchor ?? []).map((item) => [item.seq, item]));
  for (const item of entries) {
    if (boundary === undefined || item.seq <= boundary) visible.set(item.seq, item);
  }
  return {
    viewportId,
    newCount,
    visible: [...visible.values()].sort((a, b) => b.seq - a.seq),
    onScroll(event: UIEvent<HTMLDivElement>) {
      if (event.currentTarget.scrollTop > 20) setAnchor((current) => current ?? entries);
      else setAnchor(null);
    },
    follow() {
      setAnchor(null);
      document.getElementById(viewportId)?.scrollTo(0, 0);
    },
  };
}
