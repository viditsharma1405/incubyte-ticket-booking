import { describe, expect, it } from 'vitest';
import { AppError } from '../../shared/errors/app-error.js';
import {
  assertCanBook,
  assertCanCancel,
  isCancellable,
  ticketsToCancel,
} from './bookings.rules.js';

const NOW = new Date('2027-01-15T10:00:00.000Z');
const LATER = new Date('2027-02-01T00:00:00.000Z');
const OWNER = 'owner-id';

function failure(run: () => void): AppError {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('expected the rule to throw');
}

describe('assertCanBook (BR-03..06, AMB-08)', () => {
  const event = { startsAt: LATER, deletedAt: null, seatsAvailable: 10 };

  it('allows booking up to the seats available', () => {
    expect(() => assertCanBook({ event, tickets: 10, now: NOW })).not.toThrow();
  });

  it('rejects a missing event with 404', () => {
    expect(failure(() => assertCanBook({ event: null, tickets: 1, now: NOW })).code).toBe(
      'EVENT_NOT_FOUND',
    );
  });

  it('rejects a deleted event with 404, even with seats left', () => {
    const deleted = { ...event, deletedAt: NOW };
    expect(failure(() => assertCanBook({ event: deleted, tickets: 1, now: NOW })).code).toBe(
      'EVENT_NOT_FOUND',
    );
  });

  it('rejects an event starting exactly now with 409 EVENT_STARTED', () => {
    const started = { ...event, startsAt: NOW };
    const error = failure(() => assertCanBook({ event: started, tickets: 1, now: NOW }));
    expect([error.status, error.code]).toEqual([409, 'EVENT_STARTED']);
  });

  it('allows an event starting 1 ms from now', () => {
    const soon = { ...event, startsAt: new Date(NOW.getTime() + 1) };
    expect(() => assertCanBook({ event: soon, tickets: 1, now: NOW })).not.toThrow();
  });

  it('checks the start time before the seats (a started sold-out event is "started")', () => {
    const startedSoldOut = { ...event, startsAt: NOW, seatsAvailable: 0 };
    expect(failure(() => assertCanBook({ event: startedSoldOut, tickets: 1, now: NOW })).code).toBe(
      'EVENT_STARTED',
    );
  });

  it('rejects one ticket more than available with 409 INSUFFICIENT_SEATS naming the seats left', () => {
    const error = failure(() =>
      assertCanBook({ event: { ...event, seatsAvailable: 3 }, tickets: 4, now: NOW }),
    );
    expect([error.status, error.code, error.message]).toEqual([
      409,
      'INSUFFICIENT_SEATS',
      'Only 3 seats are available for this event.',
    ]);
  });

  it('uses the singular for one seat left', () => {
    const error = failure(() =>
      assertCanBook({ event: { ...event, seatsAvailable: 1 }, tickets: 2, now: NOW }),
    );
    expect(error.message).toBe('Only 1 seat is available for this event.');
  });

  it('says the event is sold out when no seats are left', () => {
    const error = failure(() =>
      assertCanBook({ event: { ...event, seatsAvailable: 0 }, tickets: 1, now: NOW }),
    );
    expect([error.code, error.message]).toEqual(['INSUFFICIENT_SEATS', 'This event is sold out.']);
  });
});

describe('assertCanCancel (BR-07, BR-08, ADR-003, ADR-006)', () => {
  const booking = { userId: OWNER, status: 'confirmed' as const };
  const event = { startsAt: LATER, deletedAt: null };
  const base = { booking, event, userId: OWNER, now: NOW };

  it('allows the owner to cancel a confirmed booking before the start', () => {
    expect(() => assertCanCancel(base)).not.toThrow();
  });

  it('allows cancelling a booking whose event was removed (ADR-006)', () => {
    expect(() => assertCanCancel({ ...base, event: { ...event, deletedAt: NOW } })).not.toThrow();
  });

  it('rejects a missing booking with 404 BOOKING_NOT_FOUND', () => {
    expect(failure(() => assertCanCancel({ ...base, booking: null })).code).toBe(
      'BOOKING_NOT_FOUND',
    );
  });

  it('rejects anyone but the owner with 403 NOT_BOOKING_OWNER, admins included', () => {
    const error = failure(() => assertCanCancel({ ...base, userId: 'someone-else' }));
    expect([error.status, error.code]).toEqual([403, 'NOT_BOOKING_OWNER']);
  });

  it('checks ownership before status, so others learn nothing about the booking', () => {
    const cancelled = { ...booking, status: 'cancelled' as const };
    expect(failure(() => assertCanCancel({ ...base, booking: cancelled, userId: 'x' })).code).toBe(
      'NOT_BOOKING_OWNER',
    );
  });

  it('rejects a second cancellation with 409 BOOKING_ALREADY_CANCELLED', () => {
    const cancelled = { ...booking, status: 'cancelled' as const };
    const error = failure(() => assertCanCancel({ ...base, booking: cancelled }));
    expect([error.status, error.code]).toEqual([409, 'BOOKING_ALREADY_CANCELLED']);
  });

  it('rejects cancelling when the event starts exactly now with 409 EVENT_STARTED', () => {
    const error = failure(() => assertCanCancel({ ...base, event: { ...event, startsAt: NOW } }));
    expect([error.status, error.code]).toEqual([409, 'EVENT_STARTED']);
  });

  it('allows cancelling 1 ms before the start', () => {
    const soon = { ...event, startsAt: new Date(NOW.getTime() + 1) };
    expect(() => assertCanCancel({ ...base, event: soon })).not.toThrow();
  });
});

describe('isCancellable (api-design §2 Booking.cancellable)', () => {
  it.each([
    ['confirmed, event in the future', 'confirmed', LATER, true],
    ['confirmed, event starts now', 'confirmed', NOW, false],
    ['cancelled, event in the future', 'cancelled', LATER, false],
  ] as const)('%s -> %s', (_case, status, startsAt, expected) => {
    expect(isCancellable({ status, startsAt, now: NOW })).toBe(expected);
  });
});

describe('ticketsToCancel (ADR-027, AMB-46)', () => {
  const booking = { tickets: 5, cancelledTickets: 2 };

  it('takes every remaining ticket when no count is given', () => {
    expect(ticketsToCancel({ booking, requested: undefined })).toBe(3);
  });

  it('takes the count asked for, up to what is left', () => {
    expect(ticketsToCancel({ booking, requested: 1 })).toBe(1);
    expect(ticketsToCancel({ booking, requested: 3 })).toBe(3);
  });

  it('refuses more than is left with 409 TOO_MANY_TICKETS', () => {
    expect(() => ticketsToCancel({ booking, requested: 4 })).toThrow(
      expect.objectContaining({
        status: 409,
        code: 'TOO_MANY_TICKETS',
        message: 'Only 3 tickets on this booking can be cancelled.',
      }),
    );
    expect(() =>
      ticketsToCancel({ booking: { tickets: 5, cancelledTickets: 4 }, requested: 2 }),
    ).toThrow('Only 1 ticket on this booking can be cancelled.');
  });
});
