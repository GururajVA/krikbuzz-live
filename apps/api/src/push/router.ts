import {
  matchIdSchema,
  pushDeviceSchema,
  pushSubscriptionSchema,
  pushToggleSchema,
  type PublicUser,
} from '@krikbuzz/shared';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../auth/middleware.js';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { isPushEndpoint, type VapidConfig } from './config.js';

const matchParams = z.object({ id: matchIdSchema });
const invalid = () =>
  new ApiError(400, 'INVALID_PUSH_SETTINGS', 'The browser supplied invalid notification settings.');
const disabled = () =>
  new ApiError(503, 'PUSH_UNAVAILABLE', 'Wicket alerts are unavailable on this server.');
const activeExpiry = () => ({ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });
const owner = (response: Response) => (response.locals.authUser as PublicUser).id;

export function createPushRouter(database: Database, secret: string, config?: VapidConfig) {
  const router = Router({ mergeParams: true });
  router.use(
    '/push',
    (_request, response, next) => {
      response.setHeader('Cache-Control', 'no-store');
      next();
    },
    authenticate(database, secret),
  );

  async function match(params: unknown) {
    const parsed = matchParams.safeParse(params);
    if (!parsed.success) throw invalid();
    const record = await database.match.findUnique({
      where: { publicId: parsed.data.id },
      select: { id: true, publicId: true },
    });
    if (!record) throw new ApiError(404, 'MATCH_NOT_FOUND', 'Match not found.');
    return record;
  }

  router.get('/push', async (request, response) => {
    const input = pushDeviceSchema.safeParse(request.query);
    if (!input.success) throw invalid();
    const record = await match(request.params);
    const stored = await database.pushSubscription.findFirst({
      where: { userId: owner(response), deviceId: input.data.deviceId, ...activeExpiry() },
      select: { enabled: true, match: { select: { publicId: true } } },
    });
    const subscribed = stored?.match.publicId === record.publicId;
    response.json({
      publicKey: config?.publicKey ?? null,
      subscribed,
      enabled: subscribed && stored?.enabled === true,
      selectedMatch: stored?.match.publicId ?? null,
    });
  });

  router.put('/push', async (request, response) => {
    if (!config) throw disabled();
    const input = pushSubscriptionSchema.safeParse(request.body);
    if (!input.success) throw invalid();
    const { deviceId, subscription } = input.data;
    if (
      !isPushEndpoint(subscription.endpoint) ||
      Buffer.from(subscription.keys.p256dh, 'base64url')[0] !== 4
    )
      throw invalid();
    const expiresAt = subscription.expirationTime ? new Date(subscription.expirationTime) : null;
    if (expiresAt && expiresAt.getTime() <= Date.now())
      throw new ApiError(
        409,
        'PUSH_SUBSCRIPTION_EXPIRED',
        'Enable alerts again to renew this subscription.',
      );
    const userId = owner(response);
    const record = await match(request.params);
    try {
      await database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        await tx.pushSubscription.deleteMany({ where: { userId, expiresAt: { lte: new Date() } } });
        const key = { userId_deviceId: { userId, deviceId } };
        const known = await tx.pushSubscription.findUnique({ where: key });
        if (!known && (await tx.pushSubscription.count({ where: { userId } })) >= 8)
          throw new ApiError(
            409,
            'PUSH_DEVICE_LIMIT',
            'This account already has eight notification devices.',
          );
        const data = {
          matchId: record.id,
          endpoint: subscription.endpoint,
          ...subscription.keys,
          expiresAt,
          enabled: true,
        };
        const changed =
          !known ||
          !known.enabled ||
          known.matchId !== record.id ||
          known.endpoint !== data.endpoint;
        await tx.pushSubscription.upsert({
          where: key,
          create: { userId, deviceId, ...data },
          update: { ...data, ...(changed ? { createdAt: new Date() } : {}) },
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ApiError(
          409,
          'PUSH_DEVICE_IN_USE',
          'This browser subscription is already linked to another device or account.',
        );
      throw error;
    }
    response.status(204).end();
  });

  router.patch('/push', async (request, response) => {
    const input = pushToggleSchema.safeParse(request.body);
    if (!input.success) throw invalid();
    if (input.data.enabled && !config) throw disabled();
    const record = await match(request.params);
    const updated = await database.pushSubscription.updateMany({
      where: {
        userId: owner(response),
        deviceId: input.data.deviceId,
        matchId: record.id,
        ...activeExpiry(),
      },
      data: {
        enabled: input.data.enabled,
        ...(input.data.enabled ? { createdAt: new Date() } : {}),
      },
    });
    if (!updated.count)
      throw new ApiError(
        404,
        'PUSH_SUBSCRIPTION_NOT_FOUND',
        'This device has no active subscription for the match.',
      );
    response.status(204).end();
  });

  router.delete('/push', async (request, response) => {
    const input = pushDeviceSchema.safeParse(request.query);
    if (!input.success) throw invalid();
    const record = await match(request.params);
    await database.pushSubscription.deleteMany({
      where: { userId: owner(response), deviceId: input.data.deviceId, matchId: record.id },
    });
    response.status(204).end();
  });
  return router;
}
