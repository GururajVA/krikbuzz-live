'use client';

import {
  ballMessageSchema,
  chatFrameSchema,
  intelligenceFrameSchema,
  leaderboardMessageSchema,
  predictionSettlementMessageSchema,
  type BallEvent,
  type ChatMessage,
  type IntelligenceFrame,
  type PredictionSettlementMessage,
} from '@krikbuzz/shared';
import { useEffect, useState } from 'react';
import { createStore, useStore } from 'zustand';

export type StreamStatus = 'connecting' | 'live' | 'reconnecting' | 'offline';
const freshScoreMs = 8_000;

export function useMatchStream(
  matchId: string,
  snapshot: BallEvent | null,
  origin: string | undefined,
) {
  const [store] = useState(() =>
    createStore<{
      ball: BallEvent | null;
      deliveries: BallEvent[];
      status: StreamStatus;
      predictionRevision: number;
      lastSettlement: PredictionSettlementMessage | null;
      connectionEpoch: number;
      chat: ChatMessage[];
      intelligence: IntelligenceFrame[];
      intelligenceRevision: number | undefined;
    }>(() => ({
      ball: snapshot,
      deliveries: snapshot ? [snapshot] : [],
      status: 'connecting',
      predictionRevision: 0,
      lastSettlement: null,
      connectionEpoch: 0,
      chat: [],
      intelligence: [],
      intelligenceRevision: undefined,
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
      const lastChat = store.getState().chat.at(-1)?.seq;
      if (lastChat !== undefined) url.searchParams.set('chatSince', String(lastChat));
      const intelligenceRevision = store.getState().intelligenceRevision;
      if (intelligenceRevision !== undefined)
        url.searchParams.set('intelligenceSince', String(intelligenceRevision));

      try {
        const socket = new WebSocket(url);
        current = socket;
        lastProgress = performance.now();
        socket.onopen = () => {
          if (current !== socket) return;
          lastProgress = performance.now();
          store.setState((state) => ({
            connectionEpoch: state.connectionEpoch + 1,
          }));
        };
        socket.onmessage = (message) => {
          if (current !== socket) return;
          try {
            const data: unknown = JSON.parse(String(message.data));
            if (data && typeof data === 'object' && 'type' in data && data.type !== 'ball') {
              if (data.type === 'commentary' || data.type === 'innings_summary') {
                const event = intelligenceFrameSchema.parse(data);
                const previous = store.getState().intelligenceRevision;
                if (
                  event.matchId !== matchId ||
                  (previous !== undefined && event.revision > previous + 1)
                ) {
                  socket.close();
                } else if (previous === undefined || event.revision > previous) {
                  store.setState(({ intelligence }) => ({
                    intelligenceRevision: event.revision,
                    intelligence: [...intelligence.slice(-119), event],
                  }));
                }
                return;
              }
              if (data.type === 'chat') {
                const event = chatFrameSchema.parse(data);
                const { chat } = store.getState();
                const previous = chat.at(-1)?.seq;
                if (
                  event.matchId !== matchId ||
                  (previous !== undefined && event.seq > previous + 1)
                ) {
                  socket.close();
                } else if (previous === undefined || event.seq > previous) {
                  store.setState({ chat: [...chat.slice(-99), event] });
                }
                return;
              }
              const schema =
                data.type === 'prediction_settlement'
                  ? predictionSettlementMessageSchema
                  : leaderboardMessageSchema;
              const event = schema.parse(data);
              if (
                event.matchId === matchId &&
                event.revision > store.getState().predictionRevision
              ) {
                store.setState({
                  predictionRevision: event.revision,
                  ...(event.type === 'prediction_settlement' ? { lastSettlement: event } : {}),
                });
              }
              return;
            }
            const ball = ballMessageSchema.parse(data);
            const lastApplied = store.getState().ball?.seq ?? 0;
            if (ball.matchId !== matchId || ball.seq > lastApplied + 1) {
              socket.close();
              return;
            }
            if (ball.seq <= lastApplied) return;
            // The snapshot and cursor become visible together.
            const fresh = Date.now() - Date.parse(ball.occurredAt) <= freshScoreMs;
            store.setState(({ deliveries }) => ({
              ball,
              deliveries: [...deliveries.slice(-319), ball],
              status: fresh ? 'live' : 'reconnecting',
            }));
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
      const state = store.getState();
      if (
        state.status === 'live' &&
        state.ball &&
        Date.now() - Date.parse(state.ball.occurredAt) > freshScoreMs
      )
        status('reconnecting');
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
