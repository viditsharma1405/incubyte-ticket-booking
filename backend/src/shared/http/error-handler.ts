import type { ErrorRequestHandler, RequestHandler } from 'express';
import { isDatabaseBusy } from '../db/errors.js';
import { AppError } from '../errors/app-error.js';
import type { Logger } from '../logger.js';
import { requestIdOf } from './request-id.js';

/** Errors raised by Express's JSON body parser carry a `type`. */
function bodyParserError(error: unknown): AppError | undefined {
  if (typeof error !== 'object' || error === null || !('type' in error)) return undefined;
  switch (error.type) {
    case 'entity.parse.failed':
      return new AppError(400, 'INVALID_JSON', 'The request body is not valid JSON.');
    case 'entity.too.large':
      return new AppError(413, 'PAYLOAD_TOO_LARGE', 'The request body is too large.');
    default:
      return undefined;
  }
}

/**
 * Maps every error to the API error envelope. Unexpected errors become a generic 500:
 * no message, stack or internal detail is ever sent to the client; they are logged instead.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, _req, res, _next) => {
    const context = { requestId: requestIdOf(res) };
    const known = error instanceof AppError ? error : bodyParserError(error);
    if (known) {
      res.status(known.status).json({
        error: {
          code: known.code,
          message: known.message,
          ...(known.details ? { details: known.details } : {}),
        },
      });
      return;
    }
    if (isDatabaseBusy(error)) {
      // Rolled back before COMMIT, so the client can safely retry (ISS-05).
      logger.warn('Database busy', error, context);
      res.set('Retry-After', '1');
      res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The service is busy. Please try again in a moment.',
        },
      });
      return;
    }
    logger.error('Unhandled error', error, context);
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
  };
}

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(new AppError(404, 'ROUTE_NOT_FOUND', `Route ${req.method} ${req.path} not found.`));
};
