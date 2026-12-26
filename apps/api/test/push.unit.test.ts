import { randomBytes } from 'node:crypto';
import { expect, test } from 'vitest';
import webPush from 'web-push';
import { createLogger } from '../src/platform/logger.js';
import { isPushEndpoint, readPushConfiguration } from '../src/push/config.js';
import { createPushSender } from '../src/push/worker.js';

const logger = createLogger('push-test', 'silent');

test('uses a matched VAPID pair and validates push service destinations', () => {
  const vapid = webPush.generateVAPIDKeys();
  const environment = {
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: 'mailto:notifications@example.test',
  };
  expect(readPushConfiguration(logger, environment)).toEqual({
    ...vapid,
    subject: environment.VAPID_SUBJECT,
  });
  expect(
    readPushConfiguration(logger, {
      ...environment,
      VAPID_PRIVATE_KEY: webPush.generateVAPIDKeys().privateKey,
    }),
  ).toBeUndefined();
  expect(readPushConfiguration(logger, {})).toBeUndefined();
  expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/browser-fixture')).toBe(true);
  expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/browser-fixture')).toBe(
    true,
  );
  expect(isPushEndpoint('https://web.push.apple.com/browser-fixture')).toBe(true);
  expect(isPushEndpoint('https://wns2-service.notify.windows.com/browser-fixture')).toBe(true);
  expect(isPushEndpoint('https://example.invalid/browser-fixture')).toBe(false);
  expect(isPushEndpoint('https://fcm.googleapis.com/browser-fixture')).toBe(false);
});

test('the production sender creates an encrypted Web Push request with VAPID, TTL and collapse topic', async () => {
  const transport: typeof fetch = async (url, options) => {
    expect(String(url)).toBe('https://fcm.googleapis.com/fcm/send/browser-fixture');
    expect(options?.method).toBe('POST');
    expect(options?.redirect).toBe('error');
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(options?.headers);
    expect(headers.get('Authorization')).toMatch(/^vapid t=/);
    expect(headers.get('Content-Encoding')).toBe('aes128gcm');
    expect(headers.get('TTL')).toBe('180');
    expect(headers.get('Topic')).toMatch(/^[A-Za-z0-9_-]{30}$/);
    const body = options?.body;
    expect(body).toBeInstanceOf(Uint8Array);
    expect(Buffer.from(body as Uint8Array).includes(Buffer.from('A batter is out.'))).toBe(false);
    return new Response(null, { status: 201 });
  };
  const send = createPushSender(
    { ...webPush.generateVAPIDKeys(), subject: 'mailto:notifications@example.test' },
    transport,
  );
  await expect(
    send(
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/browser-fixture',
        keys: {
          p256dh: webPush.generateVAPIDKeys().publicKey,
          auth: randomBytes(16).toString('base64url'),
        },
      },
      { type: 'wicket', matchId: 'demo', seq: 7, text: 'A batter is out.' },
    ),
  ).resolves.toBe(201);
});
