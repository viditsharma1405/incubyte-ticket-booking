import type { RequestHandler } from 'express';
import { AppError } from '../errors/app-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF layer 3 (ADR-014): a state-changing request that carries an Origin header must come
 * from exactly the configured frontend origin. Browsers always send Origin on cross-site
 * POST/PUT/PATCH/DELETE; requests without it (curl) are not browser CSRF and pass this layer.
 */
export function createOriginCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('Origin');
    if (!SAFE_METHODS.has(req.method) && origin !== undefined && origin !== appOrigin) {
      throw new AppError(403, 'CSRF_REJECTED', 'The request was rejected by CSRF protection.');
    }
    next();
  };
}
