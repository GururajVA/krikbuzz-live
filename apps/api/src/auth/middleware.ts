import type { PublicUser, UserRole } from '@krikbuzz/shared';
import type { RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';
import { publicUserFields } from './accounts.js';

const issuer = 'krikbuzz-live';
const audience = 'krikbuzz-api';
const claims = z.object({ sub: z.uuid(), exp: z.number().int().positive() });

function unauthorized(response: Response): never {
  response.setHeader('WWW-Authenticate', 'Bearer');
  throw new ApiError(401, 'UNAUTHENTICATED', 'A valid bearer token is required.');
}

export function signAccessToken(userId: string, secret: string): string {
  return jwt.sign({}, secret, {
    algorithm: 'HS256',
    issuer,
    audience,
    subject: userId,
    expiresIn: 3600,
  });
}

export function authenticate(database: Database, secret: string): RequestHandler {
  return async (request, response, next) => {
    const token = /^Bearer +(\S+)$/i.exec(request.get('Authorization') ?? '')?.[1];
    if (!token || token.length > 4096) unauthorized(response);

    let payload: unknown;
    try {
      payload = jwt.verify(token, secret, { algorithms: ['HS256'], issuer, audience });
    } catch {
      unauthorized(response);
    }
    const parsed = claims.safeParse(payload);
    if (!parsed.success) unauthorized(response);
    const user = await database.user.findUnique({
      where: { id: parsed.data.sub },
      select: publicUserFields,
    });
    if (!user) unauthorized(response);
    response.locals.authUser = user;
    next();
  };
}

export function requireRole(role: UserRole): RequestHandler {
  return (_request, response, next) => {
    const user = response.locals.authUser as PublicUser | undefined;
    if (!user) unauthorized(response);
    if (user.role !== role) throw new ApiError(403, 'FORBIDDEN', 'Access denied.');
    next();
  };
}
