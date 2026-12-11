import { z } from 'zod';

/** One event's seats after a committed change (payload of the events_notify_seats trigger). */
export interface SeatChange {
  id: string;
  seatsAvailable: number;
  removed: boolean;
}

/** A seat change, or "changes may have been missed: send everyone a fresh snapshot". */
export type SeatMessage = { type: 'seats'; change: SeatChange } | { type: 'resync' };

export interface SeatFeed {
  /** Returns a function that stops the delivery. */
  subscribe(listener: (message: SeatMessage) => void): () => void;
}

export interface SeatHub extends SeatFeed {
  publish(message: SeatMessage): void;
}

/** The channel the migration's trigger notifies on. */
export const SEAT_CHANNEL = 'event_seats';

const notificationSchema = z.object({
  id: z.uuid(),
  seatsAvailable: z.number().int().min(0),
  removed: z.boolean(),
});

/** Reads a trigger payload strictly; anything unexpected is ignored (null), never forwarded. */
export function parseSeatNotification(payload: string): SeatChange | null {
  let json: unknown;
  try {
    json = JSON.parse(payload);
  } catch {
    return null;
  }
  const parsed = notificationSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** In-process fan-out to the open streams. A failing subscriber never stops the others. */
export function createSeatHub(): SeatHub {
  const listeners = new Set<(message: SeatMessage) => void>();
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publish(message) {
      for (const listener of [...listeners]) {
        try {
          listener(message);
        } catch {
          // A broken stream is cleaned up by its own close handler.
        }
      }
    },
  };
}
