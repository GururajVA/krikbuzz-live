import { z } from 'zod';

export * from './match.js';
export * from './predictions.js';
export * from './chat.js';
export * from './intelligence.js';
export * from './push.js';

export const healthResponseSchema = z.strictObject({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const DEMO_MATCH_PUBLIC_ID = 'demo';

const normalizedEmail = z.string().trim().toLowerCase().pipe(z.email().max(254));

const bcryptPassword = z
  .string()
  .min(1)
  .max(72)
  .refine((password) => new TextEncoder().encode(password).byteLength <= 72, {
    message: 'Password must be at most 72 UTF-8 bytes.',
  })
  .refine((password) => !password.includes('\0'), {
    message: 'Password contains an invalid character.',
  });

export const signupRequestSchema = z.strictObject({
  email: normalizedEmail,
  password: bcryptPassword.refine(
    (password) => Array.from(password).length >= 12 && password.trim().length > 0,
    { message: 'Use a password with at least 12 characters.' },
  ),
  name: z.string().trim().min(1).max(100),
});

export const loginRequestSchema = z.strictObject({
  email: normalizedEmail,
  password: bcryptPassword,
});

export const userRoleSchema = z.enum(['fan', 'admin']);
export type UserRole = z.infer<typeof userRoleSchema>;

export const publicUserSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  role: userRoleSchema,
});
export type PublicUser = z.infer<typeof publicUserSchema>;
export const currentUserResponseSchema = z.strictObject({ user: publicUserSchema });

export const authResponseSchema = z.strictObject({
  token: z.string().min(1),
  user: publicUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;
