import { healthResponseSchema } from '@krikbuzz/shared';

const noCache = {
  headers: { 'Cache-Control': 'no-store' },
};

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const apiOrigin =
    process.env.API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:4000' : undefined);

  if (apiOrigin) {
    try {
      const origin = new URL(apiOrigin);
      const isHttp = origin.protocol === 'http:' || origin.protocol === 'https:';

      if (isHttp && origin.href === `${origin.origin}/`) {
        const response = await fetch(new URL('/api/health', origin), {
          cache: 'no-store',
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(3000),
        });

        if (response.status === 200) {
          const result = healthResponseSchema.safeParse(await response.json());

          if (result.success) {
            return Response.json(result.data, noCache);
          }
        }
      }
    } catch {
      // The browser receives the same unavailable state for runtime failures.
    }
  }

  return Response.json({ status: 'unavailable' }, { ...noCache, status: 503 });
}
