import type { AppError } from '../errors/app-error.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A malformed id can't exist, so it gets the resource's 404 before any query (ADR-013). */
export function parseId(value: string | undefined, notFound: () => AppError): string {
  if (value === undefined || !UUID.test(value)) throw notFound();
  return value;
}
