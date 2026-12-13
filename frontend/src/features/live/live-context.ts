import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
import type { WaitlistEntry } from '../../api/types';
import { OFF, type LiveSeat, type LiveSeatsStore, type LiveStatus } from './liveSeats';

export const LiveSeatsContext = createContext<LiveSeatsStore | null>(null);

const noSubscription = () => () => undefined;

/** Live seat counts; outside the provider (or without EventSource) everything is "off". */
export function useLiveSeats(): {
  status: LiveStatus;
  seatsFor: (id: string) => LiveSeat | undefined;
} {
  const store = useContext(LiveSeatsContext);
  const subscribe = useCallback(
    (listener: () => void) => (store ? store.subscribe(listener) : noSubscription()),
    [store],
  );
  const snapshot = useSyncExternalStore(subscribe, () => (store ? store.getSnapshot() : OFF));
  return {
    status: snapshot.status,
    seatsFor: (id) => (snapshot.status === 'live' ? snapshot.seats.get(id) : undefined),
  };
}

/**
 * The account's waitlist entries as the live stream last sent them (ADR-028), only while the
 * stream is live; null otherwise, so callers fall back to what they loaded.
 */
export function useLiveWaitlist(): readonly WaitlistEntry[] | null {
  const store = useContext(LiveSeatsContext);
  const subscribe = useCallback(
    (listener: () => void) => (store ? store.subscribe(listener) : noSubscription()),
    [store],
  );
  const snapshot = useSyncExternalStore(subscribe, () => (store ? store.getSnapshot() : OFF));
  return snapshot.status === 'live' ? snapshot.waitlist : null;
}
