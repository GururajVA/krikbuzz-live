import { createECDH } from 'node:crypto';
import { pushPublicKeySchema } from '@krikbuzz/shared';
import type { Logger } from 'pino';
import { z } from 'zod';

const privateKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const subjectSchema = z
  .string()
  .max(256)
  .refine((text) => {
    const url = URL.parse(text);
    if (!url) return false;
    if (url.protocol === 'mailto:')
      return z.email().safeParse(url.pathname).success && !url.search && !url.hash;
    return (
      url.protocol === 'https:' &&
      !!url.hostname &&
      url.hostname !== 'localhost' &&
      !url.username &&
      !url.password
    );
  });
const vapidSchema = z.object({
  publicKey: pushPublicKeySchema,
  privateKey: privateKeySchema,
  subject: subjectSchema,
});
export type VapidConfig = z.infer<typeof vapidSchema>;

export function readPushConfiguration(
  logger: Logger,
  input: NodeJS.ProcessEnv = process.env,
): VapidConfig | undefined {
  const settings = {
    publicKey: input.VAPID_PUBLIC_KEY?.trim(),
    privateKey: input.VAPID_PRIVATE_KEY?.trim(),
    subject: input.VAPID_SUBJECT?.trim(),
  };
  if (!Object.values(settings).some(Boolean)) return undefined;
  const parsed = vapidSchema.safeParse(settings);
  if (parsed.success) {
    try {
      const key = createECDH('prime256v1');
      key.setPrivateKey(Buffer.from(parsed.data.privateKey, 'base64url'));
      if (key.getPublicKey().toString('base64url') === parsed.data.publicKey) return parsed.data;
    } catch {
      // A bad optional push configuration must not stop scoring or authentication.
    }
  }
  logger.warn('Wicket push is disabled because the VAPID configuration is invalid');
  return undefined;
}

export function isPushEndpoint(endpoint: string) {
  const url = URL.parse(endpoint);
  if (
    !url ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    url.pathname.length < 2
  )
    return false;
  const host = url.hostname;
  return (
    (host === 'fcm.googleapis.com' && url.pathname.startsWith('/fcm/send/')) ||
    (host === 'updates.push.services.mozilla.com' && url.pathname.startsWith('/wpush/')) ||
    /^[a-z0-9-]+\.push\.apple\.com$/.test(host) ||
    /^wns[0-9]*-[a-z0-9-]+\.notify\.windows\.com$/.test(host)
  );
}
