import { describe, expect, it } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { formatMoney, moneySchema } from './money.js';

describe('moneySchema (ADR-005, api-design 1.5)', () => {
  it.each([
    [49.99, '49.99'],
    ['49.99', '49.99'],
    [0, '0.00'],
    ['0', '0.00'],
    [10, '10.00'],
    ['10.5', '10.50'],
    [99_999_999.99, '99999999.99'],
    ['99999999.99', '99999999.99'],
  ])('accepts %j as %j', (input, expected) => {
    expect(moneySchema.parse(input)).toBe(expected);
  });

  it.each([
    ['a negative number', -1],
    ['a negative string', '-0.01'],
    ['three decimals', 49.999],
    ['three decimals in a string', '49.999'],
    ['a float rounding artefact', 0.1 + 0.2],
    ['a value above 99 999 999.99', 100_000_000],
    ['exponent notation', '1e3'],
    ['a huge number', 1e21],
    ['text', 'abc'],
    ['an empty string', ''],
    ['surrounding spaces', ' 49.99 '],
    ['a boolean', true],
    ['null', null],
    ['an array', [1]],
  ])('rejects %s', (_case, input) => {
    expect(moneySchema.safeParse(input).success).toBe(false);
  });
});

describe('formatMoney', () => {
  it.each([
    ['59.9', '59.90'],
    ['0', '0.00'],
    ['99999999.99', '99999999.99'],
  ])('formats %s as %s', (value, expected) => {
    expect(formatMoney(new Prisma.Decimal(value))).toBe(expected);
  });
});
