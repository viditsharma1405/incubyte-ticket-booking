import { AppError } from '../../shared/errors/app-error.js';

export interface LiveStreams {
  /**
   * Reserves a slot for one stream, or throws (429 per user, 503 in total). `end` is called
   * by closeAll; the returned function frees the slot.
   */
  acquire(userId: string, end: () => void): () => void;
  /** Ends every open stream (shutdown). */
  closeAll(): void;
  readonly size: number;
}

/** Bounded open streams (ADR-015 style): each holds a socket and a little memory. */
export function createLiveStreams({
  max,
  maxPerUser,
}: {
  max: number;
  maxPerUser: number;
}): LiveStreams {
  const open = new Map<symbol, { userId: string; end: () => void }>();
  const countFor = (userId: string) =>
    [...open.values()].filter((stream) => stream.userId === userId).length;

  return {
    acquire(userId, end) {
      if (countFor(userId) >= maxPerUser) {
        throw new AppError(
          429,
          'TOO_MANY_STREAMS',
          'Too many live connections for this account. Close another tab and try again.',
        );
      }
      if (open.size >= max) {
        throw new AppError(
          503,
          'LIVE_UNAVAILABLE',
          'Live updates are busy. Please try again later.',
        );
      }
      const key = Symbol('stream');
      open.set(key, { userId, end });
      return () => open.delete(key);
    },
    closeAll() {
      for (const stream of [...open.values()]) stream.end();
      open.clear();
    },
    get size() {
      return open.size;
    },
  };
}
