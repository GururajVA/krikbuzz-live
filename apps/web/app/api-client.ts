import { matchesResponseSchema } from '@krikbuzz/shared';

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter: number,
  ) {
    super(message);
  }
}

export async function requestApi<T>(
  url: string,
  schema: { parse(value: unknown): T },
  options?: RequestInit,
): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', ...options });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = data as { error?: { message?: string } } | null;
    const retry = Number(response.headers.get('Retry-After'));
    throw new ApiRequestError(
      error?.error?.message ?? 'The service is temporarily unavailable.',
      response.status,
      Number.isFinite(retry) ? Math.max(0, retry) : 0,
    );
  }
  return schema.parse(data);
}

export const matchEndpoint = (id: string) => `/api/matches/${encodeURIComponent(id)}`;
export const matchesQuery = {
  queryKey: ['matches'] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    requestApi('/api/matches', matchesResponseSchema, { signal }),
  retry: false,
};
