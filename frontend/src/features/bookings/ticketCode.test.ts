import { describe, expect, it } from 'vitest';
import { barcodeBars, bookingReference } from './ticketCode';

describe('bookingReference', () => {
  it('is the first 8 characters of the id without hyphens, in capitals', () => {
    expect(bookingReference('f47ac10b-58cc-4372-a567-0e02b2c3d479')).toBe('F47AC10B');
    expect(bookingReference('b-9')).toBe('B9');
  });
});

describe('barcodeBars (decorative)', () => {
  it('is the same for the same booking and differs between bookings', () => {
    expect(barcodeBars('booking-1')).toEqual(barcodeBars('booking-1'));
    expect(barcodeBars('booking-1')).not.toEqual(barcodeBars('booking-2'));
  });

  it('has 32 bars of width 1 to 3', () => {
    const bars = barcodeBars('f47ac10b-58cc-4372-a567-0e02b2c3d479');
    expect(bars).toHaveLength(32);
    for (const width of bars) expect([1, 2, 3]).toContain(width);
  });
});
