import { z } from 'zod';

export const healthResponseSchema = z.strictObject({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const DEMO_MATCH_PUBLIC_ID = 'demo';
