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
  if (
    action !== 'chat' &&
    action !== 'predictions' &&
    !(action === 'push' && ['GET', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) &&
    !(action === 'balls' && request.method === 'GET') &&
    !(action === 'simulate' && request.method === 'POST') &&
    !(action === 'ask' && request.method === 'POST') &&
    !(action === 'intelligence' && request.method === 'GET') &&
    (action !== 'leaderboard' || request.method !== 'GET')
  ) {
    return error(404, 'NOT_FOUND', 'Endpoint not found');
  }
  const unavailable = () =>
    action === 'chat'
      ? error(503, 'CHAT_UNAVAILABLE', 'Fan chat is temporarily unavailable.')
      : action === 'ask' || action === 'intelligence'
        ? error(503, 'INTELLIGENCE_UNAVAILABLE', 'Match intelligence is temporarily unavailable.')
        : action === 'balls' || action === 'simulate'
          ? error(503, 'MATCH_FEED_UNAVAILABLE', 'The match service is temporarily unavailable.')
          : action === 'push'
            ? error(503, 'PUSH_UNAVAILABLE', 'Wicket alerts are temporarily unavailable.')
            : error(503, 'PREDICTION_FEED_UNAVAILABLE', 'Predictions are temporarily unavailable.');
  const configured =
    process.env.API_ORIGIN?.trim() ||
    (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:4000' : undefined);
  const origin = configured ? URL.parse(configured) : null;
  if (
    !origin ||
    !['http:', 'https:'].includes(origin.protocol) ||
    origin.href !== `${origin.origin}/`
  ) {
    return unavailable();
  }

  const connectionDeadline = new AbortController();
  const historyTimer =
    action === 'balls' ? setTimeout(() => connectionDeadline.abort(), 5_000) : undefined;
  try {
    const headers = new Headers();
    for (const name of ['authorization', 'if-match', 'content-type', 'idempotency-key']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    const body = ['POST', 'PUT', 'PATCH'].includes(request.method)
      ? await readBoundedBody(request)
      : undefined;
    if (body === null) return error(413, 'BODY_TOO_LARGE', 'Request body is too large');
    const url = new URL(`/api/matches/${target.data}/${action}`, origin);
    if (
      (action === 'chat' || action === 'intelligence' || action === 'balls' || action === 'push') &&
      (request.method === 'GET' || request.method === 'DELETE')
    )
      url.search = new URL(request.url).search;
    const response = await fetch(url, {
      method: request.method,
      headers,
      ...(body ? { body } : {}),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([
        request.signal,
        action === 'balls'
          ? connectionDeadline.signal
          : AbortSignal.timeout(
              (action === 'chat' || action === 'ask') && request.method === 'POST' ? 15_000 : 5_000,
            ),
      ]),
    });
    return new Response(response.body, {
      status: response.status,
      headers: {
        'Content-Type': response.headers.get('Content-Type') ?? 'application/json',
        'Cache-Control': 'no-store',
        ...(response.headers.has('Retry-After')
          ? { 'Retry-After': response.headers.get('Retry-After') ?? '' }
          : {}),
      },
    });
  } catch {
    return unavailable();
  } finally {
    // Limit the connection wait while allowing an accepted history response to finish streaming.
    clearTimeout(historyTimer);
  }
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
