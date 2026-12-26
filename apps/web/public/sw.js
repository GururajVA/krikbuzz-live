const shell = 'krikbuzz-offline-v1';
const seen = 'krikbuzz-wicket-tags-v1';
const offline = '/offline.html';
const assets = [
  offline,
  '/offline.js',
  '/offline.css',
  '/icons/match-192.png',
  '/icons/match-512.png',
  '/icons/match-maskable.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(shell)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith('krikbuzz-offline-') && name !== shell) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || event.request.method !== 'GET') return;
  if (assets.includes(url.pathname)) {
    event.respondWith(
      caches
        .open(shell)
        .then(async (cache) => (await cache.match(url.pathname)) ?? fetch(event.request)),
    );
    return;
  }
  const publicPage =
    url.pathname === '/' ||
    url.pathname === '/matches' ||
    /^\/matches\/[a-zA-Z0-9_-]{1,80}(?:\/(?:scorecard|predictions|leaderboard|chat|ask))?\/?$/.test(
      url.pathname,
    );
  if (event.request.mode === 'navigate' && publicPage) {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cache = await caches.open(shell);
        return (
          (await cache.match(offline)) ??
          new Response('The offline scorecard is unavailable.', { status: 503 })
        );
      }),
    );
  }
});

function matchPath(matchId) {
  return typeof matchId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(matchId)
    ? `/matches/${matchId}`
    : '/';
}

let pushQueue = Promise.resolve();
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data?.json();
  } catch {
    return;
  }
  if (
    data?.type !== 'wicket' ||
    matchPath(data.matchId) === '/' ||
    !Number.isSafeInteger(data.seq) ||
    data.seq < 1 ||
    typeof data.text !== 'string'
  )
    return;
  const tag = `wicket-${data.matchId}-${data.seq}`;
  const marker = `/_wicket_seen/${tag}`;
  pushQueue = pushQueue
    .catch(() => undefined)
    .then(async () => {
      const cache = await caches.open(seen);
      if (await cache.match(marker)) return;
      await self.registration.showNotification('Wicket · Krikbuzz Live', {
        body: data.text.slice(0, 240),
        tag,
        renotify: false,
        icon: '/icons/match-192.png',
        data: { matchId: data.matchId },
      });
      await cache.put(marker, new Response('shown'));
      const keys = await cache.keys();
      for (const key of keys.slice(0, Math.max(0, keys.length - 192))) await cache.delete(key);
    });
  event.waitUntil(pushQueue);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(matchPath(event.notification.data?.matchId), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((window) => window.url === target);
      if (existing) await existing.focus();
      else await self.clients.openWindow(target);
    })(),
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((windows) => {
      for (const window of windows) window.postMessage({ type: 'PUSH_SUBSCRIPTION_CHANGED' });
    }),
  );
});
