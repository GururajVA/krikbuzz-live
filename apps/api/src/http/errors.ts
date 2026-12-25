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
  }

  if (error instanceof URIError) {
    return new ApiError(400, 'INVALID_URI', 'Request URI is invalid');
  }

  return new ApiError(500, 'INTERNAL_ERROR', 'An unexpected error occurred');
}

export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _request, response, next) => {
    if (response.headersSent) {
      next(error);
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
