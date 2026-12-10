import type { z } from 'zod';
import { AppError } from '../errors/app-error.js';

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
