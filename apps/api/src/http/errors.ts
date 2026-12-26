import type { ErrorRequestHandler } from 'express';
import type { Logger } from 'pino';

export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function mapError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.parse.failed') {
      return new ApiError(400, 'INVALID_JSON', 'Request body is not valid JSON');
    }
    if (error.type === 'entity.too.large') {
      return new ApiError(413, 'BODY_TOO_LARGE', 'Request body is too large');
    }
    if (error.type === 'encoding.unsupported' || error.type === 'charset.unsupported') {
      return new ApiError(415, 'UNSUPPORTED_ENCODING', 'Request body encoding is not supported');
    }
    if (error.type === 'request.size.invalid') {
      return new ApiError(400, 'INVALID_BODY_SIZE', 'Request body size is invalid');
    }
  }

  if (error instanceof URIError) {
    return new ApiError(400, 'INVALID_URI', 'Request URI is invalid');
  }

  return new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express requires four arguments for error middleware.
  return (error: unknown, _request, response, _next) => {
    if (response.headersSent) {
      logger.warn({ requestId: response.getHeader('X-Request-Id') }, 'HTTP stream failed');
      response.destroy();
      return;
    }
    const mapped = mapError(error);
    const requestId = response.getHeader('X-Request-Id');
    if (mapped.statusCode >= 500) {
      logger.error({ requestId, code: mapped.code }, 'API request failed');
    }
    response.status(mapped.statusCode).json({
      error: { code: mapped.code, message: mapped.message },
    });
  };
}
