import { matchIdSchema } from '@krikbuzz/shared';
import { readBoundedBody } from '../../../bounded-body';

export const runtime = 'nodejs';
type Context = { params: Promise<{ id: string; action: string }> };

function error(status: number, code: string, message: string) {
  return Response.json(
    { error: { code, message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

async function forward(request: Request, context: Context) {
  const { id, action } = await context.params;
  const target = matchIdSchema.safeParse(id);
  if (!target.success) return error(400, 'INVALID_MATCH_ID', 'Invalid match ID.');
  if (action !== 'predictions' && (action !== 'leaderboard' || request.method !== 'GET')) {
    return error(404, 'NOT_FOUND', 'Endpoint not found');
  }
  const configured =
    process.env.API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:4000' : undefined);
  const origin = configured ? URL.parse(configured) : null;
  if (
    !origin ||
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.href !== `${origin.origin}/`
  ) {
    return error(503, 'PREDICTION_FEED_UNAVAILABLE', 'Predictions are temporarily unavailable.');
  }

  try {
    const headers = new Headers();
    for (const name of ['authorization', 'if-match', 'content-type']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const body = request.method === 'POST' ? await readBoundedBody(request) : undefined;
    if (body === null) return error(413, 'BODY_TOO_LARGE', 'Request body is too large');
    const response = await fetch(new URL(`/api/matches/${target.data}/${action}`, origin), {
      method: request.method,
      headers,
      ...(body ? { body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('Content-Type') ?? 'application/json',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return error(503, 'PREDICTION_FEED_UNAVAILABLE', 'Predictions are temporarily unavailable.');
  }
}

export const GET = forward;
export const POST = forward;
