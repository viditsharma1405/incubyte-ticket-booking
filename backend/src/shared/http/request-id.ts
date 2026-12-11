import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';

/** Accepted incoming ids: short and plain, so they are safe to log. */
const WELL_FORMED = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Correlation id for each request: kept from X-Request-Id when well formed (e.g. set by a
 * proxy), otherwise generated. Returned in the X-Request-Id header and attached to log entries.
 */
export const requestId: RequestHandler = (req, res, next) => {
  const incoming = req.get('X-Request-Id');
  const id = incoming !== undefined && WELL_FORMED.test(incoming) ? incoming : randomUUID();
  res.locals['requestId'] = id;
  res.set('X-Request-Id', id);
  next();
};

export function requestIdOf(res: Response): string | undefined {
  const id: unknown = res.locals['requestId'];
  return typeof id === 'string' ? id : undefined;
}
