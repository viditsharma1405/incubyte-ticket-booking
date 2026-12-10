import { describe, expect, it } from 'vitest';
import { formatEventDate, fromDateTimeInput, toDateTimeInput } from './dates';

describe('date-time input conversion (AMB-10: the API needs ISO 8601 with an offset)', () => {
  it('turns a datetime-local value into an ISO string in UTC', () => {
    const iso = fromDateTimeInput('2027-03-01T19:30');

    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(iso).getTime()).toBe(new Date(2027, 2, 1, 19, 30).getTime());
  });

  it('round-trips an API timestamp through the input format in local time', () => {
    const local = new Date(2027, 2, 1, 19, 30);

    expect(toDateTimeInput(local.toISOString())).toBe('2027-03-01T19:30');
  });

  it('returns an empty string for an empty input', () => {
    expect(fromDateTimeInput('')).toBe('');
  });
});

describe('formatEventDate', () => {
  it('shows weekday, date and time', () => {
    const text = formatEventDate(new Date(2027, 2, 1, 19, 30).toISOString(), 'en-GB');

    expect(text).toContain('Mon');
    expect(text).toContain('1 Mar 2027');
    expect(text).toContain('19:30');
  });
});
