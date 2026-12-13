/*
 * Live seat counts (ADR-022): one EventSource on GET /api/live/seats. The server sends a
 * snapshot of every upcoming event, then each committed change. The same stream carries the
 * account's own waitlist entries (`waitlist` frames, ADR-028).
 */
import type { WaitlistEntry } from '../../api/types';

export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting';

export interface LiveSeat {
  seatsAvailable: number;
  removed: boolean;
  /** Seats gained (+) or lost (−) in the latest change; 0 for snapshot values. */
  change: number;
  /** When that change arrived (ms since epoch); 0 for snapshot values. */
  changedAt: number;
}

export interface LiveSnapshot {
  status: LiveStatus;
  seats: ReadonlyMap<string, LiveSeat>;
  /** The account's waitlist entries from the latest frame; null until one arrives. */
  waitlist: readonly WaitlistEntry[] | null;
}

export interface LiveSeatsStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): LiveSnapshot;
  /** The live value, only while the stream is live (otherwise it may be stale). */
  seatsFor(id: string): LiveSeat | undefined;
  close(): void;
}

export const OFF: LiveSnapshot = { status: 'off', seats: new Map(), waitlist: null };
const CLOSED = 2; // EventSource.CLOSED

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

function parse(data: string): unknown {
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return undefined;
  }
}

function parseSnapshot(data: string): { id: string; seatsAvailable: number }[] | null {
  const value = parse(data);
  if (!Array.isArray(value)) return null;
  const items = value.filter(
    (item): item is { id: string; seatsAvailable: number } =>
      typeof (item as { id?: unknown }).id === 'string' &&
      isCount((item as { seatsAvailable?: unknown }).seatsAvailable),
  );
  return items.length === value.length ? items : null;
}

function parseChange(
  data: string,
): { id: string; seatsAvailable: number; removed: boolean } | null {
  const value = parse(data) as
    { id?: unknown; seatsAvailable?: unknown; removed?: unknown } | undefined;
  if (
    !value ||
    typeof value.id !== 'string' ||
    !isCount(value.seatsAvailable) ||
    typeof value.removed !== 'boolean'
  ) {
    return null;
  }
  return { id: value.id, seatsAvailable: value.seatsAvailable, removed: value.removed };
}

/** A waitlist frame: a list of entries, each with an id, a status and an event id. */
function parseWaitlist(data: string): WaitlistEntry[] | null {
  const value = parse(data);
  if (!Array.isArray(value)) return null;
  const valid = value.every((item: unknown) => {
    const entry = item as { id?: unknown; status?: unknown; event?: { id?: unknown } } | null;
    return (
      typeof entry?.id === 'string' &&
      typeof entry.status === 'string' &&
      typeof entry.event?.id === 'string'
    );
  });
  return valid ? (value as WaitlistEntry[]) : null;
}

export function createLiveSeatsStore({
  url = '/api/live/seats',
  retryMs = 15_000,
}: { url?: string; retryMs?: number } = {}): LiveSeatsStore {
  const listeners = new Set<() => void>();
  const Source = (globalThis as { EventSource?: typeof EventSource }).EventSource;
  let state: LiveSnapshot = Source
    ? { status: 'connecting', seats: new Map(), waitlist: null }
    : OFF;
  let source: EventSource | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = !Source;

  const set = (next: Partial<LiveSnapshot>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };

  function connect() {
    if (closed || !Source) return;
    const current = new Source(url);
    source = current;
    current.onopen = () => set({ status: 'live' });
    current.onerror = () => {
      if (closed) return;
      set({ status: 'reconnecting' });
      // CONNECTING: the browser retries by itself. CLOSED (e.g. 429/503): it has given up.
      if (current.readyState === CLOSED) {
        current.close();
        retry = setTimeout(connect, retryMs);
      }
    };
    current.addEventListener('snapshot', (message: MessageEvent<string>) => {
      const items = parseSnapshot(message.data);
      if (!items) return;
      set({
        seats: new Map(
          items.map((item) => [
            item.id,
            { seatsAvailable: item.seatsAvailable, removed: false, change: 0, changedAt: 0 },
          ]),
        ),
      });
    });
    current.addEventListener('waitlist', (message: MessageEvent<string>) => {
      const waitlist = parseWaitlist(message.data);
      if (waitlist) set({ waitlist });
    });
    current.addEventListener('seats', (message: MessageEvent<string>) => {
      const update = parseChange(message.data);
      if (!update) return;
      const previous = state.seats.get(update.id);
      const change =
        previous && !update.removed ? update.seatsAvailable - previous.seatsAvailable : 0;
      const seats = new Map(state.seats);
      seats.set(update.id, {
        seatsAvailable: update.seatsAvailable,
        removed: update.removed,
        change,
        changedAt: change === 0 ? (previous?.changedAt ?? 0) : Date.now(),
      });
      set({ seats });
    });
  }

  connect();

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => state,
    seatsFor: (id) => (state.status === 'live' ? state.seats.get(id) : undefined),
    close() {
      closed = true;
      clearTimeout(retry);
      source?.close();
      set({ status: 'off' });
    },
  };
}

/** The event with its live seat count when one is known. */
export function withLiveSeats<T extends { id: string; seatsAvailable: number }>(
  event: T,
  seatsFor: (id: string) => LiveSeat | undefined,
): T {
  const live = seatsFor(event.id);
  return live ? { ...event, seatsAvailable: live.seatsAvailable } : event;
}
