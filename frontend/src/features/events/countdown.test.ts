import { describe, expect, it } from 'vitest';
import { startsIn } from './countdown';

const now = new Date('2027-01-15T10:00:00.000Z');

describe('startsIn', () => {
  it.each([
    ['2027-01-15T10:00:30.000Z', 'Starts in less than a minute'],
    ['2027-01-15T10:01:00.000Z', 'Starts in 1 minute'],
    ['2027-01-15T10:20:00.000Z', 'Starts in 20 minutes'],
    ['2027-01-15T11:00:00.000Z', 'Starts in 1 hour'],
    ['2027-01-15T15:10:00.000Z', 'Starts in 5 hours'],
    ['2027-01-16T11:00:00.000Z', 'Starts in 1 day'],
    ['2027-01-18T09:00:00.000Z', 'Starts in 2 days'],
    ['2027-01-15T10:00:00.000Z', 'Started'],
    ['2027-01-14T10:00:00.000Z', 'Started'],
  ])('%s -> %s', (startsAt, text) => {
    expect(startsIn(startsAt, now)).toBe(text);
  });
});
