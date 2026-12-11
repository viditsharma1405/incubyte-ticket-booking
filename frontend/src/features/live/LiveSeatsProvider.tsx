import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createLiveSeatsStore, type LiveSeatsStore } from './liveSeats';
import { LiveSeatsContext } from './live-context';

/** Holds the current store so components re-render when it is created or closed. */
function createHolder() {
  let store: LiveSeatsStore | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => store,
    set: (next: LiveSeatsStore | null) => {
      store = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** One live stream for the signed-in app; none before sign-in, closed on sign-out. */
export function LiveSeatsProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const [holder] = useState(createHolder);
  useEffect(() => {
    if (!enabled) return;
    const store = createLiveSeatsStore();
    holder.set(store);
    return () => {
      store.close();
      holder.set(null);
    };
  }, [enabled, holder]);
  const store = useSyncExternalStore(holder.subscribe, holder.get);
  return <LiveSeatsContext.Provider value={store}>{children}</LiveSeatsContext.Provider>;
}
