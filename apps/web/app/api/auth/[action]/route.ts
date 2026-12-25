export const runtime = 'nodejs';
const maxRequestBytes = 32 * 1024;

function error(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  if (action !== 'signup' && action !== 'login') {
    return error(404, 'NOT_FOUND', 'Endpoint not found');
  }
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return error(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send a JSON request.');
  }

  const apiOrigin =
    process.env.API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:4000' : undefined);
  if (apiOrigin) {
    try {
      const url = new URL(apiOrigin);
      if (['http:', 'https:'].includes(url.protocol) && url.href === `${url.origin}/`) {
        // The fetch client needs a replayable body to receive an upstream 401.
        const body = new Uint8Array(maxRequestBytes);
        const reader = request.body?.getReader();
        let bytes = 0;
        if (reader) {
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              if (bytes + value.length > maxRequestBytes) {
                await reader.cancel();
                return error(413, 'BODY_TOO_LARGE', 'Request body is too large');
              }
              body.set(value, bytes);
              bytes += value.length;
            }
          } finally {
            reader.releaseLock();
          }
        }
        const upstream = await fetch(new URL(`/api/auth/${action}`, url), {
          method: 'POST',
          body: body.subarray(0, bytes),
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          redirect: 'error',
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(10_000)]),
        });
        const headers = new Headers({
          'Cache-Control': 'no-store',
          'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
        });
        for (const name of ['retry-after', 'x-request-id', 'www-authenticate']) {
          const value = upstream.headers.get(name);
          if (value) headers.set(name, value);
        }
        return new Response(upstream.body, { status: upstream.status, headers });
      }
    } catch {
      // Treat an unavailable or misconfigured API as an upstream failure.
    }
  }
  return error(503, 'AUTH_UNAVAILABLE', 'Authentication is temporarily unavailable.');
}
