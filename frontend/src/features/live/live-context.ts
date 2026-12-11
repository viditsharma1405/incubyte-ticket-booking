import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';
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
