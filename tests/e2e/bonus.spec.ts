import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { startMatchProcess } from './match-process.js';

test('install metadata and the offline shell preserve the last score and resume from its cursor', async ({
  page,
  context,
  request,
}) => {
  test.setTimeout(45_000);
  const stop = startMatchProcess('simulator');
  try {
    const cursors: number[] = [];
    page.on('websocket', (socket) => {
      const url = new URL(socket.url());
      if (url.pathname === '/ws') cursors.push(Number(url.searchParams.get('since')));
    });
    await page.goto('/matches/demo/scorecard');
    const score = page.getByRole('region', { name: 'Live scoreboard' });
    await expect(score.getByText('Simulated live', { exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const manifest = await request.get('/manifest.webmanifest');
    expect(await manifest.json()).toMatchObject({
      name: 'Krikbuzz Live',
      display: 'standalone',
      start_url: '/',
      icons: expect.arrayContaining([
        expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
      ]),
    });
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
      'href',
      '/manifest.webmanifest',
    );
    const cachePaths = await page.evaluate(async () => {
      const stores = await caches.keys();
      const requests = await Promise.all(
        stores.map(async (name) =>
          (await (await caches.open(name)).keys()).map((entry) => new URL(entry.url).pathname),
        ),
      );
      return requests.flat().sort();
    });
    expect(cachePaths).toEqual([
      '/icons/match-192.png',
      '/icons/match-512.png',
      '/icons/match-maskable.png',
      '/offline.css',
      '/offline.html',
      '/offline.js',
    ]);
    const cdp = await context.newCDPSession(page);
    const installability = await cdp.send('Page.getInstallabilityErrors');
    // The isolated Playwright profile is private. Report any app installability error.
    expect(
      installability.installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito'),
    ).toEqual([]);
    await context.setOffline(true);
    await expect(score.getByText('Offline · last known score')).toBeVisible();
    const last = Number(await score.getAttribute('data-sequence'));
    expect(last).toBeGreaterThan(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Offline scorecard' })).toBeVisible();
    await expect(
      page.getByRole('status').filter({ hasText: 'Offline · last known score' }),
    ).toBeVisible();
    await expect(page.getByRole('region', { name: 'Last known scorecard' })).toHaveAttribute(
      'data-sequence',
      String(last),
    );
    await expect(page.locator('#updated time')).not.toBeEmpty();
    await expect(page.getByRole('table', { name: 'Batting' })).toBeVisible();
    await expect(page.getByRole('table', { name: 'Bowling' })).toBeVisible();
    await expect
      .poll(async () => {
        const body = (await (await request.get('/api/matches')).json()) as {
          matches: { id: string; latestBall: { seq: number } }[];
        };
        return body.matches.find(({ id }) => id === 'demo')?.latestBall.seq ?? 0;
      })
      .toBeGreaterThan(last);
    await context.setOffline(false);
    await expect(score).toBeVisible({ timeout: 12_000 });
    await expect.poll(() => cursors.at(-1)).toBe(last);
    await expect
      .poll(async () => Number(await score.getAttribute('data-sequence')))
      .toBeGreaterThan(last);
  } finally {
    await stop();
  }
});

test('notification opt-in, stored preferences and the installed worker deliver one visible wicket per event', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['notifications']);
  const browserKey = createECDH('prime256v1').generateKeys().toString('base64url');
  const fixture = {
    endpoint: `https://fcm.googleapis.com/fcm/send/browser-test-${randomUUID()}`,
    expirationTime: null,
    keys: { p256dh: browserKey, auth: randomBytes(16).toString('base64url') },
  };
  await page.addInitScript((payload) => {
    const marker = document.documentElement;
    let permission: NotificationPermission = 'default';
    Object.defineProperty(Notification, 'permission', {
      configurable: true,
      get: () => permission,
    });
    Object.defineProperty(Notification, 'requestPermission', {
      configurable: true,
      value: async () => {
        document.documentElement.dataset.notificationRequested = 'true';
        permission = 'granted';
        return permission;
      },
    });
    marker?.removeAttribute('data-notification-requested');
    const subscription = {
      options: { applicationServerKey: null },
      toJSON: () => payload,
      unsubscribe: async () => {
        stored = null;
        return true;
      },
    };
    let stored: typeof subscription | null = null;
    Object.defineProperty(PushManager.prototype, 'getSubscription', {
      configurable: true,
      value: async () => stored,
    });
    Object.defineProperty(PushManager.prototype, 'subscribe', {
      configurable: true,
      value: async () => {
        if (permission !== 'granted') throw new Error('Permission required');
        stored = subscription;
        return subscription;
      },
    });
  }, fixture);
  await page.goto('/signup');
  await page.getByLabel('Name').fill('Notification fan');
  await page.getByLabel('Email').fill(`notification-${randomUUID()}@example.com`);
  await page.getByLabel('Password').fill('A browser push test passphrase');
  await page.getByRole('button', { name: 'Create account' }).click();
  const alerts = page.getByRole('region', { name: 'Wicket alerts' });
  const optIn = alerts.getByRole('button', { name: 'Enable wicket alerts' });
  await expect(optIn).toBeEnabled();
  expect(await page.locator('html').getAttribute('data-notification-requested')).toBeNull();
  await optIn.click();
  await expect(page.locator('html')).toHaveAttribute('data-notification-requested', 'true');
  await expect(alerts.getByText('Wicket alerts enabled on this device.')).toBeVisible();
  await alerts.getByRole('button', { name: 'Pause alerts' }).click();
  await expect(alerts.getByRole('button', { name: 'Resume alerts' })).toBeVisible();
  await alerts.getByRole('button', { name: 'Resume alerts' }).click();
  await expect(alerts.getByText('Wicket alerts resumed on this device.')).toBeVisible();

  const scope = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    // Chromium can list another registration before the worker that controls this page.
    await navigator.serviceWorker.register('/sw.js', { scope: '/notification-test/' });
    return registration.scope;
  });
  await expect
    .poll(() =>
      page.evaluate(
        async () => (await navigator.permissions.query({ name: 'notifications' })).state,
      ),
    )
    .toBe('granted');

  const cdp = await context.newCDPSession(page);
  let registrationId: string | undefined;
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
    const registration = registrations.find((record) => record.scopeURL === scope);
    if (registration)
      registrationId = registration.isDeleted ? undefined : registration.registrationId;
  });
  const pushCompletions: string[] = [];
  const displayed: string[] = [];
  cdp.on('BackgroundService.backgroundServiceEventReceived', ({ backgroundServiceEvent }) => {
    const { serviceWorkerRegistrationId, eventName, eventMetadata, instanceId } =
      backgroundServiceEvent;
    if (serviceWorkerRegistrationId !== registrationId) return;
    if (eventName === 'Push event completed') {
      pushCompletions.push(eventMetadata.find(({ key }) => key === 'Status')?.value ?? 'Unknown');
    }
    if (eventName === 'Notification displayed') displayed.push(instanceId);
  });
  await cdp.send('ServiceWorker.enable');
  await expect.poll(() => registrationId).toBeDefined();
  for (const service of ['pushMessaging', 'notifications'] as const) {
    await cdp.send('BackgroundService.startObserving', { service });
    await cdp.send('BackgroundService.setRecording', { service, shouldRecord: true });
  }
  const origin = new URL(page.url()).origin;
  const event = {
    type: 'wicket',
    matchId: 'demo',
    seq: 5001,
    text: 'The batter is out. 22/2 after 4.2 overs.',
  };
  async function deliver() {
    const before = pushCompletions.length;
    await cdp.send('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId: registrationId!,
      data: JSON.stringify(event),
    });
    // The delivery command returns before the worker has finished handling the event.
    await expect.poll(() => pushCompletions.slice(before)).toEqual(['Success']);
  }
  const notices = () =>
    page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return (await registration.getNotifications()).map(({ title, body, tag, data }) => ({
        title,
        body,
        tag,
        data,
      }));
    });
  await deliver();
  await expect.poll(notices).toEqual([
    {
      title: 'Wicket · Krikbuzz Live',
      body: event.text,
      tag: 'wicket-demo-5001',
      data: { matchId: 'demo' },
    },
  ]);
  await deliver();
  await expect.poll(async () => (await notices()).length).toBe(1);
  await expect.poll(() => displayed).toEqual(['wicket-demo-5001']);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const cache = await caches.open('krikbuzz-wicket-tags-v1');
        return (await cache.keys()).length;
      }),
    )
    .toBe(1);
  await alerts.getByRole('button', { name: 'Unsubscribe this device' }).click();
  await expect(alerts.getByText('Device unsubscribed.')).toBeVisible();
  await expect(optIn).toBeEnabled();
});

test('voice handles denied permission and an editable transcript through the real grounded endpoint', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let first = true;
    class TestRecognition {
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      onresult: ((event: unknown) => void) | null = null;
      start() {
        if (first) {
          first = false;
          queueMicrotask(() => this.onerror?.({ error: 'not-allowed' }));
        } else {
          queueMicrotask(() => this.onstart?.());
        }
      }
      stop() {
        this.onresult?.({
          results: [Object.assign([{ transcript: 'What is the score' }], { isFinal: true })],
        });
        this.onend?.();
      }
      abort() {}
    }
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: TestRecognition,
    });
  });
  await page.goto('/matches/demo/ask');
  const ask = page.getByRole('region', { name: 'Ask the Match' });
  await ask.getByRole('button', { name: 'Use microphone' }).click();
  await expect(ask.getByRole('alert')).toHaveText(/Microphone permission is blocked/);
  await ask.getByRole('button', { name: 'Use microphone' }).click();
  await expect(ask.getByRole('status').filter({ hasText: 'Listening…' })).toBeVisible();
  await ask.getByRole('button', { name: 'Stop listening' }).click();
  const input = ask.getByLabel('Question about this match');
  await expect(input).toHaveValue('What is the score');
  await input.fill('Who will definitely win the match?');
  const answer = page.waitForResponse('**/api/matches/demo/ask');
  await ask.getByRole('button', { name: 'Ask', exact: true }).click();
  const response = await answer;
  expect(response.request().postDataJSON()).toEqual({
    question: 'Who will definitely win the match?',
  });
  expect(response.status()).toBe(200);
  await expect(
    ask.getByText(/cannot determine who will win|This fixture is complete/),
  ).toBeVisible();
});
