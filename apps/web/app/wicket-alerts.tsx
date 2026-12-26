'use client';

import { pushSettingsSchema, pushSubscriptionSchema } from '@krikbuzz/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useId, useSyncExternalStore } from 'react';
import { ApiRequestError, matchEndpoint, requestApi } from './api-client';
import { useAuth } from './auth/auth-session';
import { PanelError, PanelSkeleton } from './panel-state';

const subscribeCapability = () => () => undefined;
const unsupported = () => false;
const empty = { parse: () => undefined };
const deviceKey = ['push-device'] as const;
const nativeKey = ['push-browser-subscription'] as const;
const deviceStorage = 'krikbuzz:notification-device:v1';

function getDeviceId() {
  const known = localStorage.getItem(deviceStorage);
  if (known && /^[a-f0-9-]{36}$/i.test(known)) return known;
  const id = crypto.randomUUID();
  localStorage.setItem(deviceStorage, id);
  return id;
}

function asKey(value: string) {
  const binary = atob(
    value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4),
  );
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isSameKey(subscription: PushSubscription, key: Uint8Array) {
  // Some browsers omit the optional applicationServerKey field on an existing subscription.
  const stored = subscription.options.applicationServerKey;
  if (!stored) return true;
  const bytes = new Uint8Array(stored);
  return bytes.length === key.length && bytes.every((byte, index) => byte === key[index]);
}

async function waitForWorker() {
  const registration = await navigator.serviceWorker.register('/sw.js');
  if (registration.active) return registration;
  let deadline: number | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_resolve, reject) => {
        deadline = window.setTimeout(
          () => reject(new Error('The service worker did not activate.')),
          6_000,
        );
      }),
    ]);
  } finally {
    window.clearTimeout(deadline);
  }
}

export function WicketAlerts({ matchId }: { matchId: string }) {
  const heading = useId();
  const session = useAuth((state) => state.session);
  const supported = useSyncExternalStore(
    subscribeCapability,
    () =>
      window.isSecureContext &&
      'Notification' in window &&
      'PushManager' in window &&
      'serviceWorker' in navigator,
    unsupported,
  );
  const client = useQueryClient();
  const device = useQuery({
    queryKey: deviceKey,
    queryFn: async () => getDeviceId(),
    staleTime: Infinity,
    retry: false,
    enabled: supported && !!session,
  });
  const browser = useQuery({
    queryKey: nativeKey,
    queryFn: async () => {
      const registration = await waitForWorker();
      return {
        registration,
        subscription: await registration.pushManager.getSubscription(),
        permission: Notification.permission,
      };
    },
    retry: false,
    enabled: supported && !!session,
  });
  const endpoint = `${matchEndpoint(matchId)}/push`;
  const key = ['push-settings', matchId, session?.user.id, device.data] as const;
  const preferenceUrl = `${endpoint}?deviceId=${device.data ?? ''}`;
  const settings = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      requestApi(preferenceUrl, pushSettingsSchema, {
        signal,
        headers: { Authorization: `Bearer ${session?.token}` },
      }),
    enabled: !!session && !!device.data && supported,
    retry: false,
  });
  const change = useMutation({
    mutationFn: async (
      action:
        | { kind: 'enable'; permission: Promise<NotificationPermission> }
        | { kind: 'pause' | 'resume' | 'unsubscribe' },
    ) => {
      if (!session || !device.data || !browser.data)
        throw new Error('This device is not ready. Try again.');
      const headers = {
        Authorization: `Bearer ${session.token}`,
        'Content-Type': 'application/json',
      };
      const { registration } = browser.data;
      if (action.kind === 'unsubscribe') {
        await requestApi(preferenceUrl, empty, { method: 'DELETE', headers });
        const subscription = await registration.pushManager.getSubscription();
        await subscription?.unsubscribe();
        return 'Device unsubscribed.';
      }
      if (action.kind === 'pause' || action.kind === 'resume') {
        const enabled = action.kind === 'resume';
        await requestApi(endpoint, empty, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ deviceId: device.data, enabled }),
        });
        return enabled
          ? 'Wicket alerts resumed on this device.'
          : 'Wicket alerts paused on this device.';
      }
      if (action.kind !== 'enable' || !settings.data?.publicKey)
        throw new Error('Wicket alerts are unavailable on this server.');
      const permission = await action.permission;
      if (permission !== 'granted')
        throw new Error(
          permission === 'denied'
            ? 'Notifications are blocked in this browser. Allow them in site settings to enable wicket alerts.'
            : 'Notification permission was not granted.',
        );
      const applicationServerKey = asKey(settings.data.publicKey);
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && !isSameKey(subscription, applicationServerKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      if (!subscription) {
        try {
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          });
        } catch {
          throw new Error(
            'The browser push service could not subscribe this device. Check the browser settings and try again.',
          );
        }
      }
      const data = pushSubscriptionSchema.parse({
        deviceId: device.data,
        subscription: subscription.toJSON(),
      });
      await requestApi(endpoint, empty, { method: 'PUT', headers, body: JSON.stringify(data) });
      return 'Wicket alerts enabled on this device.';
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['push-settings'] });
      void client.invalidateQueries({ queryKey: nativeKey });
    },
  });

  useEffect(() => {
    if (!supported) return;
    const changed = (event: MessageEvent<{ type?: string }>) => {
      if (event.data?.type === 'PUSH_SUBSCRIPTION_CHANGED') {
        void client.invalidateQueries({ queryKey: nativeKey });
        void client.invalidateQueries({ queryKey: ['push-settings'] });
      }
    };
    navigator.serviceWorker.addEventListener('message', changed);
    return () => navigator.serviceWorker.removeEventListener('message', changed);
  }, [client, supported]);

  const ready = browser.isSuccess && settings.isSuccess && device.isSuccess;
  const active =
    !!settings.data?.subscribed &&
    !!browser.data?.subscription &&
    browser.data.permission === 'granted';
  return (
    <section className="panel wicket-alerts" aria-labelledby={heading}>
      <div className="panel-heading compact">
        <h2 id={heading}>Wicket alerts</h2>
      </div>
      {!supported ? (
        <p className="empty-copy">
          Wicket alerts are unavailable in this browser or browsing mode.
        </p>
      ) : !session ? (
        <p className="empty-copy">
          <Link href="/login">Log in</Link> to set up notifications for this match.
        </p>
      ) : device.isError || browser.isError || settings.isError ? (
        <PanelError
          message="Notification settings could not be loaded."
          retry={() => {
            void device.refetch();
            void browser.refetch();
            if (device.data) void settings.refetch();
          }}
        />
      ) : !ready ? (
        <PanelSkeleton label="Loading wicket alerts" rows={2} />
      ) : (
        <>
          {!settings.data.publicKey && (
            <p className="empty-copy">Wicket alerts are not configured on this server.</p>
          )}
          {settings.data.publicKey && browser.data.permission === 'denied' && (
            <p className="empty-copy">
              Notifications are blocked. You can change permission in your browser’s site settings.
            </p>
          )}
          {settings.data.subscribed && !browser.data.subscription && (
            <p className="empty-copy">
              This browser’s subscription expired. Enable alerts again to renew it.
            </p>
          )}
          {settings.data.selectedMatch && !settings.data.subscribed && (
            <p className="empty-copy">
              This device follows another match. Enabling alerts here switches its match.
            </p>
          )}
          {active && (
            <p className="empty-copy">
              {settings.data.enabled ? 'Enabled' : 'Paused'} on this device.
            </p>
          )}
          <div className="profile-actions">
            {settings.data.publicKey &&
              browser.data.permission !== 'denied' &&
              (active ? (
                <button
                  type="button"
                  disabled={change.isPending}
                  onClick={() =>
                    change.mutate({ kind: settings.data.enabled ? 'pause' : 'resume' })
                  }
                >
                  {settings.data.enabled ? 'Pause alerts' : 'Resume alerts'}
                </button>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={change.isPending}
                  onClick={() => {
                    const permission =
                      Notification.permission === 'default'
                        ? Notification.requestPermission()
                        : Promise.resolve(Notification.permission);
                    change.mutate({ kind: 'enable', permission });
                  }}
                >
                  Enable wicket alerts
                </button>
              ))}
            {settings.data.subscribed && (
              <button
                type="button"
                disabled={change.isPending}
                onClick={() => change.mutate({ kind: 'unsubscribe' })}
              >
                Unsubscribe this device
              </button>
            )}
          </div>
        </>
      )}
      {change.isPending && (
        <p role="status" className="empty-copy">
          Updating wicket alerts…
        </p>
      )}
      {change.isSuccess && (
        <p role="status" className="empty-copy">
          {change.data}
        </p>
      )}
      {change.isError && (
        <p role="alert" className="inline-error">
          {change.error instanceof ApiRequestError || change.error instanceof Error
            ? change.error.message
            : 'Wicket alerts could not be updated.'}
        </p>
      )}
    </section>
  );
}
