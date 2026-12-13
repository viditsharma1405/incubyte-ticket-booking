import { describe, expect, it, vi } from 'vitest';
import {
  WAITLIST_CHANNEL,
  createSeatHub,
  parseSeatNotification,
  parseWaitlistNotification,
} from './seat-feed.js';

const ID = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';

describe('parseSeatNotification (payload of the events_notify_seats trigger)', () => {
  it('reads id, seats available and the removed flag', () => {
    expect(parseSeatNotification(`{"id":"${ID}","seatsAvailable":12,"removed":false}`)).toEqual({
      id: ID,
      seatsAvailable: 12,
      removed: false,
    });
  });

  it.each([
    ['not JSON', 'nope'],
    ['a missing id', '{"seatsAvailable":1,"removed":false}'],
    ['a non-UUID id', '{"id":"x","seatsAvailable":1,"removed":false}'],
    ['negative seats', `{"id":"${ID}","seatsAvailable":-1,"removed":false}`],
    ['fractional seats', `{"id":"${ID}","seatsAvailable":1.5,"removed":false}`],
    ['a missing removed flag', `{"id":"${ID}","seatsAvailable":1}`],
  ])('ignores %s', (_case, payload) => {
    expect(parseSeatNotification(payload)).toBeNull();
  });

  it('drops unknown fields, so nothing extra ever reaches a browser', () => {
    expect(
      parseSeatNotification(`{"id":"${ID}","seatsAvailable":1,"removed":true,"secret":"x"}`),
    ).toEqual({ id: ID, seatsAvailable: 1, removed: true });
  });
});

describe('createSeatHub', () => {
  it('delivers published messages to every subscriber until it unsubscribes', () => {
    const hub = createSeatHub();
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = hub.subscribe(first);
    hub.subscribe(second);
    const message = {
      type: 'seats',
      change: { id: ID, seatsAvailable: 4, removed: false },
    } as const;

    hub.publish(message);
    stopFirst();
    hub.publish({ type: 'resync' });

    expect(first).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledWith(message);
    expect(second).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenLastCalledWith({ type: 'resync' });
  });

  it('keeps delivering when one subscriber throws', () => {
    const hub = createSeatHub();
    const healthy = vi.fn();
    hub.subscribe(() => {
      throw new Error('broken subscriber');
    });
    hub.subscribe(healthy);

    hub.publish({ type: 'resync' });

    expect(healthy).toHaveBeenCalledOnce();
  });
});

describe('parseWaitlistNotification (ADR-028)', () => {
  const eventId = '6f1c0f4e-3a52-4c55-9d5e-2b8a7c9d0e1f';
  const userId = '0b7a4f8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

  it('reads the trigger payload', () => {
    expect(parseWaitlistNotification(JSON.stringify({ eventId, userId }))).toEqual({
      eventId,
      userId,
    });
  });

  it.each([
    ['not JSON', '{'],
    ['a missing user', JSON.stringify({ eventId })],
    ['a non-uuid event', JSON.stringify({ eventId: 'x', userId })],
    ['an array', '[]'],
  ])('ignores %s', (_label, payload) => {
    expect(parseWaitlistNotification(payload)).toBeNull();
  });

  it('listens on its own channel', () => {
    expect(WAITLIST_CHANNEL).toBe('waitlist_entries');
  });
});
