const origin = new URL(process.argv[2]);
if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) {
  throw new Error('Use the bare public HTTPS origin.');
}

async function read(path) {
  const response = await fetch(new URL(path, origin), {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  if (response.status !== 200) throw new Error(`${path} returned HTTP ${response.status}.`);
  return response;
}

async function nextDelivery(cursor) {
  const url = new URL('/ws', origin);
  url.protocol = 'wss:';
  url.searchParams.set('matchId', 'demo');
  url.searchParams.set('since', String(cursor));
  const socket = new WebSocket(url);
  let deadline;

  try {
    return await new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('Timed out waiting for a fresh ball.')), 15_000);
      socket.addEventListener('error', () => reject(new Error('Public WSS failed.')), {
        once: true,
      });
      socket.addEventListener(
        'close',
        () => reject(new Error('Public WSS closed before a ball.')),
        {
          once: true,
        },
      );
      socket.addEventListener('message', ({ data }) => {
        try {
          const frame = JSON.parse(data);
          if (frame.type !== 'ball') return;
          const age = Math.abs(Date.now() - Date.parse(frame.occurredAt));
          if (frame.seq !== cursor + 1 || !Number.isFinite(age) || age > 45_000) {
            throw new Error('Public ball did not advance the cursor with a fresh delivery.');
          }
          resolve(frame.seq);
        } catch (error) {
          reject(error);
        }
      });
    });
  } finally {
    clearTimeout(deadline);
    socket.close();
  }
}

const health = await read('/api/health');
if ((await health.text()) !== '{"status":"ok"}') throw new Error('Unexpected liveness body.');
const feed = await (await read('/api/matches')).json();
const cursor = feed.matches.find(({ id }) => id === 'demo')?.latestBall?.seq;
if (!Number.isSafeInteger(cursor) || cursor < 1) throw new Error('Missing public demo cursor.');
const next = await nextDelivery(cursor);
console.log(
  `Trusted HTTPS and exact liveness passed. Public WSS advanced demo ${cursor} → ${next}.`,
);
