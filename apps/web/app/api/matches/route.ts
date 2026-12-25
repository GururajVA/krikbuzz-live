import { matchesResponseSchema } from '@krikbuzz/shared';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  const configured =
    process.env.API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:4000' : undefined);
  const origin = configured ? URL.parse(configured) : null;
  if (
    origin &&
    ['http:', 'https:'].includes(origin.protocol) &&
    origin.href === `${origin.origin}/`
  ) {
    try {
      const response = await fetch(new URL('/api/matches', origin), {
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(3_000)]),
      });
      if (response.ok) {
        const data = matchesResponseSchema.safeParse(await response.json());
        if (data.success) return Response.json(data.data, { headers });
      }
    } catch {
      // The client can retain its last committed score until the feed recovers.
    }
  }
  return Response.json(
    { error: { code: 'FEED_UNAVAILABLE', message: 'The match feed is unavailable.' } },
    { status: 503, headers },
  );
}
