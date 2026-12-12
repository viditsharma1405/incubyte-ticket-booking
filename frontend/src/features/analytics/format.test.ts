import { describe, expect, it } from 'vitest';
import {
  defaultRange,
  formatDay,
  formatPercent,
  formatRangeLabel,
  indiaToday,
  rangeError,
} from './format';

describe('indiaToday', () => {
  it('is the India calendar date, which changes at 18:30 UTC', () => {
    expect(indiaToday(new Date('2026-12-10T18:29:59Z'))).toBe('2026-12-10');
    expect(indiaToday(new Date('2026-12-10T18:30:00Z'))).toBe('2026-12-11');
  });
});

describe('defaultRange', () => {
  it('is the last 30 India days including today', () => {
    expect(defaultRange(new Date('2027-01-15T10:00:00Z'))).toEqual({
      from: '2026-12-17',
      to: '2027-01-15',
    });
  });
});

describe('rangeError', () => {
  it('accepts a range whose end is not before its start', () => {
    expect(rangeError('2026-12-01', '2026-12-01')).toBeNull();
  });

  it('needs both dates, the end not before the start', () => {
    expect(rangeError('', '2026-12-01')).toBe('Choose a start date.');
    expect(rangeError('2026-12-01', '')).toBe('Choose an end date.');
    expect(rangeError('2026-12-02', '2026-12-01')).toBe(
      'The end date must not be before the start date.',
    );
  });
});

describe('formatting', () => {
  it('formats a day and a range, without shifting the calendar date', () => {
    expect(formatDay('2026-12-01', 'en-GB')).toBe('1 Dec 2026');
    expect(formatRangeLabel('2026-12-01', '2026-12-10', 'en-GB')).toBe('1 Dec 2026 – 10 Dec 2026');
    expect(formatRangeLabel('2026-12-05', '2026-12-05', 'en-GB')).toBe('5 Dec 2026');
  });

  it('formats percentages with one decimal and a dash for "not applicable"', () => {
    expect(formatPercent(40)).toBe('40.0%');
    expect(formatPercent(33.3)).toBe('33.3%');
    expect(formatPercent(null)).toBe('—');
  });
});
