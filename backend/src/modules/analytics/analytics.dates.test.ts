import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors/app-error.js';
import { addDays, indiaToday, isCalendarDate, resolveRange } from './analytics.dates.js';

describe('indiaToday', () => {
  it('is the India calendar date, which changes at 18:30 UTC', () => {
    expect(indiaToday(new Date('2026-12-10T18:29:59.999Z'))).toBe('2026-12-10');
    expect(indiaToday(new Date('2026-12-10T18:30:00.000Z'))).toBe('2026-12-11');
  });
});

describe('isCalendarDate', () => {
  it('accepts real YYYY-MM-DD dates only', () => {
    expect(isCalendarDate('2026-12-01')).toBe(true);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(isCalendarDate('12/01/2026')).toBe(false);
    expect(isCalendarDate('2026-12-1')).toBe(false);
    expect(isCalendarDate('2026-12-01T00:00:00Z')).toBe(false);
  });
});

describe('addDays', () => {
  it('moves across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-10', -29)).toBe('2026-11-11');
  });
});

const now = new Date('2026-12-10T20:00:00.000Z'); // 11 Dec 01:30 in India

function rangeError(run: () => unknown) {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return { status: (error as AppError).status, details: (error as AppError).details };
  }
  throw new Error('expected a validation error');
}

describe('resolveRange', () => {
  it('defaults to the last 30 India days including today', () => {
    expect(resolveRange({}, now, 366)).toEqual({ from: '2026-11-12', to: '2026-12-11' });
  });

  it('runs from `from` to today when only `from` is given', () => {
    expect(resolveRange({ from: '2026-12-01' }, now, 366)).toEqual({
      from: '2026-12-01',
      to: '2026-12-11',
    });
  });

  it('covers the 30 days ending at `to` when only `to` is given', () => {
    expect(resolveRange({ to: '2026-06-30' }, now, 366)).toEqual({
      from: '2026-06-01',
      to: '2026-06-30',
    });
  });

  it('keeps both dates, a single day included', () => {
    expect(resolveRange({ from: '2026-12-05', to: '2026-12-05' }, now, 366)).toEqual({
      from: '2026-12-05',
      to: '2026-12-05',
    });
  });

  it('rejects `from` after `to`', () => {
    expect(
      rangeError(() => resolveRange({ from: '2026-12-02', to: '2026-12-01' }, now, 366)),
    ).toEqual({
      status: 400,
      details: [{ field: 'to', message: 'must not be before from' }],
    });
  });

  it('rejects `from` after today when `to` is left out', () => {
    expect(rangeError(() => resolveRange({ from: '2026-12-12' }, now, 366)).details).toEqual([
      { field: 'to', message: 'must not be before from' },
    ]);
  });

  it('allows exactly the maximum number of days, inclusive, and no more', () => {
    expect(resolveRange({ from: '2026-01-01', to: '2026-01-10' }, now, 10)).toEqual({
      from: '2026-01-01',
      to: '2026-01-10',
    });
    expect(
      rangeError(() => resolveRange({ from: '2026-01-01', to: '2026-01-11' }, now, 10)),
    ).toEqual({
      status: 400,
      details: [{ field: 'from', message: 'the range must be at most 10 days' }],
    });
  });

  it('shortens the default range when the limit is below 30 days', () => {
    expect(resolveRange({}, now, 7)).toEqual({ from: '2026-12-05', to: '2026-12-11' });
  });
});
