import { Router } from 'express';
import type { UserRole } from '../../generated/prisma/enums.js';
import type { Clock } from '../../shared/clock/clock.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Logger } from '../../shared/logger.js';
import { currentAuth, type AuthMiddleware } from '../auth/index.js';
import type { LiveStreams } from './live-streams.js';
import type { SeatFeed, SeatMessage } from './seat-feed.js';
import { sseComment, sseFrame } from './sse.js';

/** Idle proxies commonly drop connections after 30–60 s without bytes. */
const HEARTBEAT_MS = 25_000;
/** How long the browser waits before reconnecting after the stream ends. */
const RETRY_MS = 5_000;

interface SeatSnapshot {
  id: string;
  seatsAvailable: number;
}

/** The account's own waitlist entries, as GET /api/waitlist/me returns them (ADR-028). */
export type ListWaitlist = (user: {
  id: string;
  role: UserRole;
}) => Promise<readonly { event: { id: string } }[]>;

/**
 * GET /api/live/seats (ADR-022): a Server-Sent Events stream of seat counts. It starts with a
 * snapshot of every upcoming event, then pushes each committed change. The stream ends after
 * maxLifetimeMs; EventSource reconnects and the session is checked again.
 *
 * With `listWaitlist` (ADR-028) the stream also sends the account's own waitlist entries as a
 * `waitlist` frame: after the first snapshot, after every resync, and after each change to an
 * entry of this account or on an event where it has one (which can move its position).
 */
export function createLiveRouter({
  feed,
  streams,
  db,
  clock,
  auth,
  logger,
  maxLifetimeMs,
  listWaitlist,
}: {
  feed: SeatFeed;
  streams: LiveStreams;
  db: Database;
  clock: Clock;
  auth: AuthMiddleware;
  logger: Logger;
  maxLifetimeMs: number;
  listWaitlist?: ListWaitlist;
}): Router {
  const router = Router();

  const loadSnapshot = (): Promise<SeatSnapshot[]> =>
    db.event.findMany({
      where: { deletedAt: null, startsAt: { gt: clock.now() } },
      select: { id: true, seatsAvailable: true },
      orderBy: { startsAt: 'asc' },
    });

  // A resync reaches every stream at once: they share one query, started after the resync.
  let resyncLoad: Promise<SeatSnapshot[]> | null = null;
  const loadResyncSnapshot = () => {
    resyncLoad ??= loadSnapshot().finally(() => {
      resyncLoad = null;
    });
    return resyncLoad;
  };

  router.get('/seats', auth.authenticate, async (req, res) => {
    let closed = false;
    const end = () => {
      if (!closed) res.end();
    };
    const { user } = currentAuth(req);
    const release = streams.acquire(user.id, end);

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // nginx and similar proxies: do not buffer the stream
    });
    res.flushHeaders();
    res.write(`retry: ${RETRY_MS}\n\n`);

    // Changes heard while a snapshot is loading wait here, then follow it in commit order, so a
    // stream never ends on a value older than the snapshot.
    let pending: SeatMessage[] | null = [];

    // Waitlist loads for this stream: at most one at a time, and one more if a change arrived
    // meanwhile, so the last frame sent is never older than the last change heard.
    let waitingOn = new Set<string>();
    let loadingWaitlist = false;
    let reloadWaitlist = false;

    async function sendWaitlist(): Promise<void> {
      if (!listWaitlist || closed) return;
      if (loadingWaitlist) {
        reloadWaitlist = true;
        return;
      }
      loadingWaitlist = true;
      try {
        do {
          reloadWaitlist = false;
          const entries = await listWaitlist({ id: user.id, role: user.role });
          waitingOn = new Set(entries.map((entry) => entry.event.id));
          if (!closed) res.write(sseFrame('waitlist', entries));
        } while (reloadWaitlist && !closed);
      } catch (error) {
        logger.warn('Live stream could not load the waitlist; the client will reconnect', error);
        end();
      } finally {
        loadingWaitlist = false;
      }
    }

    const deliver = (message: SeatMessage) => {
      if (closed) return;
      if (message.type === 'seats') {
        res.write(sseFrame('seats', message.change));
      } else if (message.type === 'waitlist') {
        const { eventId, userId } = message.change;
        // While a load runs, any change may postdate what it read: load once more.
        if (loadingWaitlist) reloadWaitlist = true;
        else if (userId === user.id || waitingOn.has(eventId)) void sendWaitlist();
      } else {
        void sendSnapshot(loadResyncSnapshot).then(sendWaitlist);
      }
    };

    async function sendSnapshot(load: () => Promise<SeatSnapshot[]>): Promise<void> {
      pending ??= [];
      try {
        const snapshot = await load();
        if (!closed) res.write(sseFrame('snapshot', snapshot));
      } catch (error) {
        logger.warn('Live stream could not load seats; the client will reconnect', error);
        end();
        return;
      }
      const queued = pending;
      pending = null;
      queued.forEach(deliver);
    }

    const unsubscribe = feed.subscribe((message) => {
      if (pending) pending.push(message);
      else deliver(message);
    });
    const heartbeat = setInterval(() => {
      if (!closed) res.write(sseComment('ping'));
    }, HEARTBEAT_MS);
    const lifetime = setTimeout(end, maxLifetimeMs);

    res.on('close', () => {
      closed = true;
      clearInterval(heartbeat);
      clearTimeout(lifetime);
      unsubscribe();
      release();
    });

    await sendSnapshot(loadSnapshot);
    await sendWaitlist();
  });

  return router;
}
