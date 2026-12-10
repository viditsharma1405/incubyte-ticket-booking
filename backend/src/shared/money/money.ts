import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.js';

const MAX_PRICE = new Prisma.Decimal('99999999.99'); // numeric(10,2)
const MONEY_FORMAT = /^\d+(\.\d{1,2})?$/;

/**
 * A money amount from a request (ADR-005): a JSON number or a numeric string, 0 to
 * 99 999 999.99, at most two decimals. Output: an exact two-decimal string ("10.50"),
 * which Prisma stores in numeric columns without floating-point conversion.
 */
export const moneySchema = z
  .union([z.number(), z.string()], { error: 'must be a number' })
  .transform((value, ctx) => {
    const text = typeof value === 'number' ? String(value) : value;
    if (!MONEY_FORMAT.test(text)) {
      ctx.addIssue({
        code: 'custom',
        message: 'must be a non-negative amount with at most 2 decimals',
      });
      return z.NEVER;
    }
    const amount = new Prisma.Decimal(text);
    if (amount.greaterThan(MAX_PRICE)) {
      ctx.addIssue({ code: 'custom', message: 'must be at most 99999999.99' });
      return z.NEVER;
    }
    return amount.toFixed(2);
  });

/** Money in responses: a string with exactly two decimals, e.g. "49.90". */
export function formatMoney(amount: Prisma.Decimal): string {
  return amount.toFixed(2);
}
