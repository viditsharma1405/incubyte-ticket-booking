import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createShutdown } from './shutdown.js';

/*
 * Graceful shutdown order (ADR-023 as reviewed): stop accepting connections → let in-flight
 * requests finish → stop the worker → close the pool and the seat feed → exit. Everything fits in
 * the 10 s grace: HTTP drain gets grace − worker stop − 1 s, and a hard deadline exits at 10 s.
 */
const GRACE = 10_000;
const WORKER_STOP = 5_000;

function fakes() {
  const events: string[] = [];
  let closeCallback: (() => void) | undefined;
  let stopWorker!: () => void;
  let finishResources!: () => void;
  const deps = {
    server: {
      close: vi.fn((cb: () => void) => {
        events.push('server.close');
        closeCallback = cb;
      }),
      closeIdleConnections: vi.fn(() => events.push('closeIdleConnections')),
      closeAllConnections: vi.fn(() => events.push('closeAllConnections')),
    },
    liveStreams: { closeAll: vi.fn(() => events.push('liveStreams.closeAll')) },
    worker: {
      stop: vi.fn(() => {
        events.push('worker.stop');
        return new Promise<void>((resolve) => (stopWorker = resolve));
      }),
    },
    closeResources: vi.fn(() => {
      events.push('closeResources');
      return new Promise<void>((resolve) => (finishResources = resolve));
    }),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    exit: vi.fn((code: number) => events.push(`exit ${code}`)),
    graceMs: GRACE,
    workerStopMs: WORKER_STOP,
  };
  return {
    deps,
    events,
    /** The HTTP server has closed its last connection. */
    drained: () => closeCallback?.(),
    workerStopped: () => stopWorker(),
    resourcesClosed: () => finishResources(),
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createShutdown', () => {
  it('stops HTTP first, then the worker, then the pool, then exits 0', async () => {
    const f = fakes();
    createShutdown(f.deps)('SIGTERM');
    await flush();

    expect(f.events).toEqual(['server.close', 'liveStreams.closeAll', 'closeIdleConnections']);
    expect(f.deps.worker.stop).not.toHaveBeenCalled();

    f.drained();
    await flush();
    expect(f.events.at(-1)).toBe('worker.stop');
    expect(f.deps.closeResources).not.toHaveBeenCalled();

    f.workerStopped();
    await flush();
    expect(f.events.at(-1)).toBe('closeResources');
    expect(f.deps.exit).not.toHaveBeenCalled();

    f.resourcesClosed();
    await flush();
    expect(f.events.slice(3)).toEqual(['worker.stop', 'closeResources', 'exit 0']);
  });

  it('force-closes connections still open when the HTTP budget runs out', async () => {
    const f = fakes();
    createShutdown(f.deps)('SIGTERM');

    // Budget: 10 000 − 5 000 (worker) − 1 000 (pool) = 4 000 ms.
    await vi.advanceTimersByTimeAsync(3_999);
    expect(f.deps.server.closeAllConnections).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.deps.server.closeAllConnections).toHaveBeenCalledOnce();
    expect(f.deps.worker.stop).not.toHaveBeenCalled();

    f.drained();
    await flush();
    expect(f.deps.worker.stop).toHaveBeenCalledOnce();
  });

  it('does not force-close when the requests finish in time', async () => {
    const f = fakes();
    createShutdown(f.deps)('SIGTERM');
    f.drained();
    await flush();
    f.workerStopped();
    await flush();
    f.resourcesClosed();
    await vi.advanceTimersByTimeAsync(GRACE * 2);
    expect(f.deps.server.closeAllConnections).not.toHaveBeenCalled();
    expect(f.deps.exit.mock.calls).toEqual([[0]]);
  });

  it('exits 1 at the grace deadline if a step hangs', async () => {
    const f = fakes();
    createShutdown(f.deps)('SIGTERM');
    f.drained();
    f.workerStopped();
    // closeResources never finishes.
    await vi.advanceTimersByTimeAsync(GRACE - 1);
    expect(f.deps.exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(f.deps.exit.mock.calls).toEqual([[1]]);
  });

  it('ignores a second signal', async () => {
    const f = fakes();
    const shutdown = createShutdown(f.deps);
    shutdown('SIGTERM');
    shutdown('SIGINT');
    await flush();
    expect(f.deps.server.close).toHaveBeenCalledOnce();
  });

  it('refuses a worker stop timeout that leaves under 1 s for HTTP', () => {
    const f = fakes();
    expect(() => createShutdown({ ...f.deps, workerStopMs: 8_001 })).toThrow(
      /WORKER_STOP_TIMEOUT_MS/,
    );
    expect(() => createShutdown({ ...f.deps, workerStopMs: 8_000 })).not.toThrow();
  });
});
