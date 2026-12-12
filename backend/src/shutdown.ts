import type { Logger } from './shared/logger.js';

/** Time kept at the end of the grace for closing the pool and the seat feed. */
const CLOSE_RESERVE_MS = 1_000;
/** The least time in-flight HTTP requests get to finish. */
const MIN_HTTP_DRAIN_MS = 1_000;

export interface ShutdownDependencies {
  server: {
    close(callback: () => void): void;
    closeIdleConnections(): void;
    closeAllConnections(): void;
  };
  liveStreams: { closeAll(): void };
  /** Bounded by its own stop timeout (`workerStopMs`); never rejects. */
  worker: { stop(): Promise<void> };
  /** Closes the database pool and the seat feed; must not reject. */
  closeResources(): Promise<unknown>;
  logger: Logger;
  exit(code: number): void;
  /** Whole shutdown, from the signal to exit. */
  graceMs: number;
  /** WORKER_STOP_TIMEOUT_MS. */
  workerStopMs: number;
}

/**
 * Graceful shutdown, one step after another so nothing uses the pool after it closes:
 * 1. stop accepting connections; end live streams and idle keep-alive connections;
 * 2. wait for in-flight requests, at most grace − worker stop − 1 s, then force-close the rest;
 * 3. stop the worker (no new ticks; the running step may finish, at most `workerStopMs`);
 * 4. close the pool and the seat feed; exit 0.
 * A hard deadline exits 1 at `graceMs` if a step hangs. The worker keeps ticking during step 2,
 * which is safe: the pool is still open.
 */
export function createShutdown(deps: ShutdownDependencies): (signal: string) => void {
  const httpDrainMs = deps.graceMs - deps.workerStopMs - CLOSE_RESERVE_MS;
  if (httpDrainMs < MIN_HTTP_DRAIN_MS) {
    throw new Error(
      `WORKER_STOP_TIMEOUT_MS leaves under ${MIN_HTTP_DRAIN_MS} ms of the shutdown grace for HTTP`,
    );
  }
  const { server, logger } = deps;
  let stopping = false;

  return (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info(`${signal} received, shutting down`);

    const deadline = setTimeout(() => {
      logger.error('Shutdown did not finish within the grace period; exiting');
      deps.exit(1);
    }, deps.graceMs);
    deadline.unref();
    const forceHttp = setTimeout(() => {
      logger.warn('HTTP drain time over; closing remaining connections');
      server.closeAllConnections();
    }, httpDrainMs);
    forceHttp.unref();

    server.close(() => {
      clearTimeout(forceHttp);
      void deps.worker
        .stop()
        .then(() => deps.closeResources())
        .then(() => {
          clearTimeout(deadline);
          deps.exit(0);
        });
    });
    // Live streams never go idle on their own: end them so the server can close (ADR-022).
    deps.liveStreams.closeAll();
    server.closeIdleConnections();
  };
}
