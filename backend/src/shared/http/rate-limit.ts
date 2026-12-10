import type { RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { AppError } from '../errors/app-error.js';

/**
 * Per-IP fixed-window rate limiter (in memory, one process) answering with the API error
 * envelope. Behind a reverse proxy, Express's `trust proxy` must be configured so req.ip is
 * the client's address.
 */
export function createRateLimiter({
  windowMs,
  limit,
}: {
  windowMs: number;
  limit: number;
}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => {
      next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please try again later.'));
    },
  });
}
