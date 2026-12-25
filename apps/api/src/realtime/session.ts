import WebSocket from 'ws';
import { MAX_SOCKET_BYTES, RealtimeCapacityError, type Frame } from './pages.js';

export function createScoreSession(
  socket: WebSocket,
  since: bigint,
  read: (after: bigint, through: bigint) => Promise<Frame[]>,
  remove: () => void,
  onReadError: () => void,
  heartbeatMs: number,
  maxBytes = MAX_SOCKET_BYTES,
) {
  let cursor = since;
  let target = since;
  let replayThrough: bigint | undefined;
  let initialized = false;
  let pumping = false;
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let pingAt = Date.now() + Math.random() * heartbeatMs;
  let pongBy = 0;
  let writingSince = 0;

  function close(code: number, reason: string) {
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.close(code, reason);
    closeTimer = setTimeout(() => socket.terminate(), 1_000).unref();
  }

  async function send(frame: Frame) {
    if (socket.bufferedAmount + frame.bytes > maxBytes) throw new RealtimeCapacityError();
    writingSince = Date.now();
    try {
      await new Promise<void>((resolve, reject) => {
        socket.send(frame.payload, (error) => (error ? reject(error) : resolve()));
      });
    } finally {
      writingSince = 0;
    }
  }

  async function pump() {
    pumping = true;
    try {
      while (socket.readyState === WebSocket.OPEN && cursor < target) {
        const through =
          replayThrough !== undefined && cursor < replayThrough ? replayThrough : target;
        const frames = await read(cursor, through);
        for (const frame of frames) {
          if (socket.readyState !== WebSocket.OPEN) return;
          await send(frame);
          cursor = frame.seq;
        }
      }
    } catch (error) {
      if (error instanceof RealtimeCapacityError) close(1013, 'Retry from last applied sequence');
      else if (socket.readyState === WebSocket.OPEN) {
        onReadError();
        close(1011, 'Score stream temporarily unavailable');
      }
    } finally {
      pumping = false;
      wake();
    }
  }

  function wake() {
    if (initialized && !pumping && cursor < target && socket.readyState === WebSocket.OPEN) {
      void pump();
    }
  }

  socket.on('pong', () => {
    pongBy = 0;
  });
  socket.on('message', () => close(1008, 'Read-only match stream'));
  socket.on('error', () => socket.terminate());
  socket.once('close', () => {
    clearTimeout(closeTimer);
    remove();
  });

  return {
    close,
    notify(head: bigint) {
      if (head > target) target = head;
      wake();
    },
    begin(head: bigint) {
      if (since > head) {
        close(1008, 'Cursor ahead of committed match');
        return;
      }
      replayThrough = head;
      initialized = true;
      if (head > target) target = head;
      wake();
    },
    heartbeat(now: number) {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (pongBy && now >= pongBy) socket.terminate();
      else if (writingSince && now - writingSince >= 5_000) close(1013, 'Slow score stream reader');
      else if (!pongBy && now >= pingAt) {
        pongBy = now + heartbeatMs;
        pingAt = now + heartbeatMs;
        socket.ping();
      }
    },
  };
}
