import WebSocket from 'ws';
import { MAX_SOCKET_BYTES, RealtimeCapacityError, type Frame } from './pages.js';

export function createScoreSession(
  socket: WebSocket,
  since: bigint,
  chatSince: bigint,
  read: (after: bigint, through: bigint) => Promise<Frame[]>,
  readPredictions: (after: bigint, through: bigint) => Promise<Frame[]>,
  readChat: (after: bigint, through: bigint) => Promise<Frame[]>,
  remove: () => void,
  onReadError: () => void,
  heartbeatMs: number,
  maxBytes = MAX_SOCKET_BYTES,
) {
  let cursor = since;
  let target = since;
  let predictionCursor = 0n;
  let predictionTarget = 0n;
  let chatCursor = chatSince;
  let chatTarget = chatSince;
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
      while (socket.readyState === WebSocket.OPEN && hasWork()) {
        const stream =
          cursor < target ? 'balls' : predictionCursor < predictionTarget ? 'predictions' : 'chat';
        const through =
          replayThrough !== undefined && cursor < replayThrough ? replayThrough : target;
        const frames =
          stream === 'balls'
            ? await read(cursor, through)
            : stream === 'predictions'
              ? await readPredictions(predictionCursor, predictionTarget)
              : await readChat(chatCursor, chatTarget);
        for (const frame of frames) {
          if (socket.readyState !== WebSocket.OPEN) return;
          await send(frame);
          if (stream === 'balls') cursor = frame.seq;
          else if (stream === 'predictions') predictionCursor = frame.seq;
          else chatCursor = frame.seq;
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

  function hasWork() {
    return cursor < target || predictionCursor < predictionTarget || chatCursor < chatTarget;
  }

  function wake() {
    if (initialized && !pumping && hasWork() && socket.readyState === WebSocket.OPEN) {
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
    notify(head: bigint, revision: bigint, chatHead: bigint) {
      if (head > target) target = head;
      if (revision > predictionTarget) predictionTarget = revision;
      if (chatHead > chatTarget) chatTarget = chatHead;
      wake();
    },
    begin(head: bigint, revision: bigint, chatHead: bigint) {
      if (since > head || chatSince > chatHead) {
        close(1008, 'Cursor ahead of committed match');
        return;
      }
      replayThrough = head;
      // Send the latest auxiliary revision once on join. The browser also reloads its scoreboard reads.
      predictionCursor = revision > 0n ? revision - 1n : 0n;
      if (revision > predictionTarget) predictionTarget = revision;
      if (chatHead > chatTarget) chatTarget = chatHead;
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
