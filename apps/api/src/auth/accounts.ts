import { randomBytes } from 'node:crypto';
import type { PublicUser } from '@krikbuzz/shared';
import bcrypt from 'bcrypt';
import { Prisma } from '../generated/prisma/client.js';
import { ApiError } from '../http/errors.js';
import type { Database } from '../platform/database.js';

export const publicUserFields = {
  id: true,
  email: true,
  name: true,
  role: true,
} as const;

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

type Credentials = { email: string; password: string };

export async function createAccounts(database: Database) {
  const dummyHash = await hashPassword(randomBytes(32).toString('base64url'));

  return {
    async signup({ email, password, name }: Credentials & { name: string }): Promise<PublicUser> {
      const passwordHash = await hashPassword(password);
      try {
        return await database.user.create({
          data: { email, name, passwordHash, role: 'fan' },
          select: publicUserFields,
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ApiError(409, 'ACCOUNT_EXISTS', 'An account already uses that email.');
        }
        throw error;
      }
    },

    async login({ email, password }: Credentials): Promise<PublicUser> {
      const account = await database.user.findUnique({
        where: { email },
        select: { ...publicUserFields, passwordHash: true },
      });
      const valid = await bcrypt.compare(password, account?.passwordHash ?? dummyHash);
      if (!account || !valid) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      }
      const { id, name, role } = account;
      return { id, email: account.email, name, role };
    },
  };
}
