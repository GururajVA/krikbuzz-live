import { z } from 'zod';

export const pushDeviceSchema = z.strictObject({ deviceId: z.uuid() });
export const pushPublicKeySchema = z.string().regex(/^[A-Za-z0-9_-]{87}$/);
export const pushSubscriptionSchema = pushDeviceSchema.extend({
  subscription: z.strictObject({
    endpoint: z.url().max(2048),
    expirationTime: z.number().int().positive().max(8_640_000_000_000_000).nullable().optional(),
    keys: z.strictObject({
      p256dh: pushPublicKeySchema,
      auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    }),
  }),
});
export const pushToggleSchema = pushDeviceSchema.extend({ enabled: z.boolean() });
export const pushSettingsSchema = z.strictObject({
  publicKey: pushPublicKeySchema.nullable(),
  subscribed: z.boolean(),
  enabled: z.boolean(),
  selectedMatch: z.string().nullable(),
});
