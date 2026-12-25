'use client';

import { ballMessageSchema, type BallEvent } from '@krikbuzz/shared';
import { useEffect, useState } from 'react';
import { createStore, useStore } from 'zustand';

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';

export function useMatchStream(
  matchId: string,
  snapshot: BallEvent | null,
  origin: string | undefined,
) {
  const [store] = useState(() =>
    createStore<{ ball: BallEvent | null; status: StreamStatus }>(() => ({
      ball: snapshot,
      status: 'connecting',
    })),
  );
  const state = useStore(store);

  useEffect(() => {
    let current: WebSocket | undefined;
    let retryTimer: number | undefined;
    let lastProgress = 0;
    let attempts = 0;
    let disposed = false;
    const status = (value: StreamStatus) => store.setState({ status: value });

    function disconnect() {
      window.clearTimeout(retryTimer);
      const socket = current;
      current = undefined;
      socket?.close();
    }

    function offline() {
      disconnect();
      status('offline');
    }

    function retry() {
      if (disposed) return;
      if (!navigator.onLine) return offline();
      status('reconnecting');
      const ceiling = Math.min(10_000, 400 * 2 ** Math.min(attempts++, 5));
      retryTimer = window.setTimeout(connect, ceiling * (0.5 + Math.random() * 0.5));
    }

    function connect() {
      if (disposed || current) return;
      if (!navigator.onLine) return offline();
      window.clearTimeout(retryTimer);
      const url = new URL('/ws', origin ?? window.location.origin);
      if (url.protocol === 'http:') url.protocol = 'ws:';
      if (url.protocol === 'https:') url.protocol = 'wss:';
      url.searchParams.set('matchId', matchId);
      url.searchParams.set('since', String(store.getState().ball?.seq ?? 0));

      try {
        const socket = new WebSocket(url);
        current = socket;
        lastProgress = performance.now();
        socket.onopen = () => {
          if (current !== socket) return;
          lastProgress = performance.now();
          status('live');
        };
        socket.onmessage = (message) => {
          if (current !== socket) return;
          try {
            const ball = ballMessageSchema.parse(JSON.parse(String(message.data)));
            const lastApplied = store.getState().ball?.seq ?? 0;
            if (ball.matchId !== matchId || ball.seq > lastApplied + 1) {
              socket.close();
              return;
            }
            if (ball.seq <= lastApplied) return;
            // The snapshot and cursor become visible together.
            store.setState({ ball, status: 'live' });
            lastProgress = performance.now();
            attempts = 0;
          } catch {
            socket.close();
          }
        };
        socket.onerror = () => {
          if (current === socket) socket.close();
        };
        socket.onclose = () => {
          if (current !== socket) return;
          current = undefined;
          retry();
        };
      } catch {
        retry();
      }
    }

    function online() {
      attempts = 0;
      status('reconnecting');
      connect();
    }

    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    const watchdog = window.setInterval(() => {
      if (current && performance.now() - lastProgress > 12_000) {
        disconnect();
        retry();
      }
    }, 2_000);
    connect();

    return () => {
      disposed = true;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      window.clearInterval(watchdog);
      disconnect();
    };
  }, [matchId, origin, store]);

  return state;
}
