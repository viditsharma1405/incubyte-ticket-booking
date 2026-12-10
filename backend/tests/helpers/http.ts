import type { Response } from 'supertest';
import { expect } from 'vitest';

export interface ErrorBody {
  error: { code: string; message: string; details?: { field: string; message: string }[] };
}

/** Asserts the status and the error envelope's code, and returns the error for further checks. */
export function expectError(res: Response, status: number, code: string): ErrorBody['error'] {
  expect(res.status, JSON.stringify(res.body)).toBe(status);
  const body = res.body as ErrorBody;
  expect(body.error.code).toBe(code);
  expect(typeof body.error.message).toBe('string');
  return body.error;
}

/** Field names listed in a VALIDATION_ERROR's details, sorted. */
export function detailFields(error: ErrorBody['error']): string[] {
  return (error.details ?? []).map((detail) => detail.field).sort();
}
