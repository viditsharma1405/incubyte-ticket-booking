import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '../../test/fakeEventSource';
import { createLiveSeatsStore } from './liveSeats';

beforeEach(() => {
  FakeEventSource.reset();
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('live seats store (FR-LIVE-02)', () => {
  it('is off, and never throws, in a browser without EventSource', () => {
    vi.stubGlobal('EventSource', undefined);

    const store = createLiveSeatsStore();

    expect(store.getSnapshot().status).toBe('off');
    expect(store.seatsFor('e-1')).toBeUndefined();
  });

  it('connects to /api/live/seats and is live once the stream opens', () => {
    const store = createLiveSeatsStore();
    expect(FakeEventSource.latest().url).toBe('/api/live/seats');
    expect(store.getSnapshot().status).toBe('connecting');

    FakeEventSource.latest().open();

    expect(store.getSnapshot().status).toBe('live');
  });

  it('takes the snapshot quietly, then records each change with its size and time', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-15T10:00:00Z'));
    const store = createLiveSeatsStore();
    const source = FakeEventSource.latest();
    source.open();

    source.emit('snapshot', [{ id: 'e-1', seatsAvailable: 10 }]);
    expect(store.seatsFor('e-1')).toEqual({
      seatsAvailable: 10,
      removed: false,
      change: 0,
      changedAt: 0,
    });

    source.emit('seats', { id: 'e-1', seatsAvailable: 8, removed: false });
    expect(store.seatsFor('e-1')).toEqual({
      seatsAvailable: 8,
      removed: false,
      change: -2,
      changedAt: Date.parse('2027-01-15T10:00:00Z'),
    });

    source.emit('seats', { id: 'e-1', seatsAvailable: 8, removed: true });
    expect(store.seatsFor('e-1')).toMatchObject({ removed: true, change: 0 });
  });

  it('ignores malformed messages', () => {
    const store = createLiveSeatsStore();
    const source = FakeEventSource.latest();
    source.open();
    source.emit('snapshot', [{ id: 'e-1', seatsAvailable: 10 }]);
    const before = store.getSnapshot();

    source.emit('seats', 'not json');
    source.emit('seats', { id: 'e-1', seatsAvailable: 'many', removed: false });
    source.emit('snapshot', { nope: true });

    expect(store.getSnapshot()).toBe(before);
  });

  it('only trusts its numbers while live: a reconnecting stream may be stale', () => {
    const store = createLiveSeatsStore();
    const source = FakeEventSource.latest();
    source.open();
    source.emit('snapshot', [{ id: 'e-1', seatsAvailable: 10 }]);

    source.fail('retrying');

    expect(store.getSnapshot().status).toBe('reconnecting');
    expect(store.seatsFor('e-1')).toBeUndefined();
    source.open();
    expect(store.seatsFor('e-1')).toMatchObject({ seatsAvailable: 10 });
  });

  it('opens a new stream after a delay when the browser gives up', () => {
    vi.useFakeTimers();
    const store = createLiveSeatsStore({ retryMs: 15_000 });
    FakeEventSource.latest().fail('closed');
    expect(store.getSnapshot().status).toBe('reconnecting');
    expect(FakeEventSource.instances).toHaveLength(1);

    vi.advanceTimersByTime(15_000);

    expect(FakeEventSource.instances).toHaveLength(2);
  });

  it('notifies subscribers, and stops everything on close', () => {
    vi.useFakeTimers();
    const store = createLiveSeatsStore({ retryMs: 1_000 });
    const listener = vi.fn();
    store.subscribe(listener);
    const source = FakeEventSource.latest();
    source.open();
    expect(listener).toHaveBeenCalled();
    source.fail('closed');

    store.close();
    vi.advanceTimersByTime(5_000);

    expect(source.readyState).toBe(FakeEventSource.CLOSED);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(store.getSnapshot().status).toBe('off');
  });
});

describe('live waitlist entries (FR-LIVE-03, ADR-028)', () => {
  const entry = {
    id: 'w-1',
    status: 'notified',
    position: null,
    notificationEligible: true,
    joinedAt: '2027-01-14T09:00:00.000Z',
    notifiedAt: '2027-01-15T10:00:00.000Z',
    notificationExpiresAt: '2027-01-15T10:30:00.000Z',
    event: { id: 'e-1', name: 'Rock Night' },
  };

  it('has none until the stream sends them', () => {
    const store = createLiveSeatsStore();
    FakeEventSource.latest().open();

    expect(store.getSnapshot().waitlist).toBeNull();
  });

  it('keeps the latest list from each waitlist frame', () => {
    const store = createLiveSeatsStore();
    const source = FakeEventSource.latest();
    source.open();

    source.emit('waitlist', [{ ...entry, status: 'waiting', position: 2 }]);
    source.emit('waitlist', [entry]);

    expect(store.getSnapshot().waitlist).toEqual([entry]);
  });

  it.each([
    ['not JSON', '{'],
    ['not a list', { id: 'w-1' }],
    ['an entry without an event', [{ id: 'w-1', status: 'waiting' }]],
  ])('ignores a frame that is %s', (_label, data) => {
    const store = createLiveSeatsStore();
    const source = FakeEventSource.latest();
    source.open();
    source.emit('waitlist', [entry]);

    source.emit('waitlist', data);

    expect(store.getSnapshot().waitlist).toEqual([entry]);
  });
});
