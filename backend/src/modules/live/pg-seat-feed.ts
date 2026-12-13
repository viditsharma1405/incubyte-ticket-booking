import pg from 'pg';
import type { Logger } from '../../shared/logger.js';
import {
  SEAT_CHANNEL,
  WAITLIST_CHANNEL,
  createSeatHub,
  parseSeatNotification,
  parseWaitlistNotification,
  type SeatFeed,
} from './seat-feed.js';

export interface PgSeatFeed extends SeatFeed {
  /** Resolves once the first LISTEN is active. */
  ready(): Promise<void>;
  close(): Promise<void>;
}

/**
 * LISTENs on one dedicated PostgreSQL connection (outside the Prisma pool) and republishes each
 * seat change in-process. Every API instance runs its own feed, so all instances see every
 * change without a broker. If the connection drops, it reconnects with backoff and then asks
 * the streams to resync, because changes made while disconnected were not heard.
 */
export function createPgSeatFeed({
  connectionString,
  logger,
  retryMs = 1_000,
  maxRetryMs = 30_000,
}: {
  connectionString: string;
  logger: Logger;
  retryMs?: number;
  maxRetryMs?: number;
}): PgSeatFeed {
  const hub = createSeatHub();
  const dead = new WeakSet<pg.Client>();
  let current: pg.Client | null = null;
  let closed = false;
  let heardBefore = false;
  let delay = retryMs;
  let timer: NodeJS.Timeout | undefined;
  let markReady: () => void = () => undefined;
  const readyPromise = new Promise<void>((resolve) => (markReady = resolve));

  function retry(client: pg.Client): void {
    if (closed || dead.has(client)) return;
    dead.add(client);
    if (current === client) current = null;
    client.end().catch(() => undefined);
    timer = setTimeout(() => void connect(), delay);
    timer.unref();
    delay = Math.min(delay * 2, maxRetryMs);
  }

  async function connect(): Promise<void> {
    if (closed) return;
    const client = new pg.Client({ connectionString });
    client.on('notification', (message) => {
      if (message.payload === undefined) return;
      if (message.channel === SEAT_CHANNEL) {
        const change = parseSeatNotification(message.payload);
        if (change) hub.publish({ type: 'seats', change });
        else logger.warn('Ignored a malformed seat notification');
      } else if (message.channel === WAITLIST_CHANNEL) {
        const change = parseWaitlistNotification(message.payload);
        if (change) hub.publish({ type: 'waitlist', change });
        else logger.warn('Ignored a malformed waitlist notification');
      }
    });
    client.on('error', (error) => {
      logger.warn('Live seat feed lost its database connection', error);
      retry(client);
    });
    client.on('end', () => retry(client));
    try {
      await client.connect();
      await client.query(`LISTEN ${SEAT_CHANNEL}`);
      await client.query(`LISTEN ${WAITLIST_CHANNEL}`);
    } catch (error) {
      logger.warn('Live seat feed could not connect; retrying', error);
      retry(client);
      return;
    }
    if (closed) {
      await client.end().catch(() => undefined);
      return;
    }
    current = client;
    delay = retryMs;
    if (heardBefore) hub.publish({ type: 'resync' });
    heardBefore = true;
    markReady();
  }

  void connect();

  return {
    subscribe: (listener) => hub.subscribe(listener),
    ready: () => readyPromise,
    async close() {
      closed = true;
      clearTimeout(timer);
      const client = current;
      current = null;
      if (client) {
        dead.add(client);
        await client.end().catch(() => undefined);
      }
    },
  };
}
