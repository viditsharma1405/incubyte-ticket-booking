import { describe, expect, it } from 'vitest';
import { normaliseVenueText, venueDateOf } from './venues.rules.js';

describe('venueDateOf (India, UTC+05:30)', () => {
  it.each([
    ['2027-02-28T18:29:59.999Z', '2027-02-28'],
    ['2027-02-28T18:30:00.000Z', '2027-03-01'],
    ['2027-03-01T18:29:59.999Z', '2027-03-01'],
    ['2027-12-31T18:30:00.000Z', '2028-01-01'],
  ])('%s is %s in India', (instant, date) => {
    expect(venueDateOf(new Date(instant))).toBe(date);
  });
});

describe('normaliseVenueText', () => {
  it('trims and collapses whitespace, keeping case', () => {
    expect(normaliseVenueText('  Sunset \t  Lawn \n')).toBe('Sunset Lawn');
  });
});
