import { readBoundedBody } from '../../bounded-body';

export const runtime = 'nodejs';

function error(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

async function forward(request: Request, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const getUser = request.method === 'GET' && action === 'me';
  if (!getUser && (request.method !== 'POST' || (action !== 'signup' && action !== 'login'))) {
    return error(404, 'NOT_FOUND', 'Endpoint not found');
  }
  if (
    !getUser &&
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')
  ) {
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
        const body = getUser ? undefined : await readBoundedBody(request);
        if (body === null) return error(413, 'BODY_TOO_LARGE', 'Request body is too large');
        const auth = request.headers.get('authorization');
        const upstream = await fetch(new URL(`/api/auth/${action}`, url), {
          method: request.method,
          ...(body ? { body } : {}),
          headers: getUser
            ? auth
              ? { Authorization: auth }
              : {}
            : { 'Content-Type': 'application/json' },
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

export const GET = forward;
export const POST = forward;
