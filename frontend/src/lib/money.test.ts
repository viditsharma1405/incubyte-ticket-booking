import { describe, expect, it } from 'vitest';
import { estimateTotal, formatMoney } from './money';

describe('formatMoney', () => {
  it('formats the API amount string in the configured currency', () => {
    expect(formatMoney('1234.50', 'INR', 'en-IN')).toBe('₹1,234.50');
    expect(formatMoney('19.99', 'USD', 'en-US')).toBe('$19.99');
  });

  it('shows free events as a zero amount', () => {
    expect(formatMoney('0.00', 'INR', 'en-IN')).toBe('₹0.00');
  });
});

describe('estimateTotal (display only; the server computes the real total)', () => {
  it('multiplies in whole cents, avoiding floating-point errors', () => {
    expect(estimateTotal('19.99', 3)).toBe('59.97');
    expect(estimateTotal('0.10', 3)).toBe('0.30');
    expect(estimateTotal('99999999.99', 1000)).toBe('99999999990.00');
  });

  it('handles prices without decimals', () => {
    expect(estimateTotal('25', 2)).toBe('50.00');
  });
});
