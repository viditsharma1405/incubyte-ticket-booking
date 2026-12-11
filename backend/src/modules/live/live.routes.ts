import { Router } from 'express';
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

/**
 * GET /api/live/seats (ADR-022): a Server-Sent Events stream of seat counts. It starts with a
 * snapshot of every upcoming event, then pushes each committed change. The stream ends after
 * maxLifetimeMs; EventSource reconnects and the session is checked again.
 */
export function createLiveRouter({
  feed,
  streams,
  db,
  clock,
  auth,
  logger,
  maxLifetimeMs,
}: {
  feed: SeatFeed;
  streams: LiveStreams;
  db: Database;
  clock: Clock;
  auth: AuthMiddleware;
  logger: Logger;
  maxLifetimeMs: number;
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
    const release = streams.acquire(currentAuth(req).user.id, end);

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

    const deliver = (message: SeatMessage) => {
      if (closed) return;
      if (message.type === 'seats') res.write(sseFrame('seats', message.change));
      else void sendSnapshot(loadResyncSnapshot);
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
  });

  return router;
}
