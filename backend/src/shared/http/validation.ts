import { z } from 'zod';
import { AppError } from '../errors/app-error.js';

/** A 400 VALIDATION_ERROR for one field, for rules checked outside the schema (e.g. against the clock). */
export function fieldError(field: string, message: string): AppError {
  return new AppError(400, 'VALIDATION_ERROR', 'The request is invalid.', [{ field, message }]);
}

/**
 * Validates request input with a Zod schema. Unknown fields are stripped by the schemas;
 * failures become 400 VALIDATION_ERROR with one detail per invalid field.
 */
export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  input: unknown,
): z.output<Schema> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new AppError(
    400,
    'VALIDATION_ERROR',
    'The request is invalid.',
    result.error.issues.map((issue) => ({
      field: issue.path.length > 0 ? issue.path.join('.') : 'body',
      message: issue.message,
    })),
  );
}

/** A string field with the API's messages for a missing value and a wrong type. */
export function requiredString() {
  return z.string({
    error: (issue) => (issue.input === undefined ? 'is required' : 'must be a string'),
  });
}

/** A JSON integer (never a numeric string, AMB-11) within [min, max]. */
export function wholeNumber(min: number, max: number) {
  return z
    .number({ error: 'must be a whole number' })
    .int('must be a whole number')
    .min(min, `must be at least ${min}`)
    .max(max, `must be at most ${max}`);
}

/** ISO 8601 date-time with an explicit offset or Z (AMB-10), as a Date. */
export const isoDateTime = z.iso
  .datetime({ offset: true, error: 'must be an ISO 8601 date-time with a time zone' })
  .transform((value) => new Date(value));
