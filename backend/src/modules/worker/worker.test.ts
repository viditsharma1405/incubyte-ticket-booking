import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from '../../shared/logger.js';
import { createWorker, type WorkerStep } from './worker.js';

const NOW = new Date('2027-01-15T10:00:00Z');
const clock = { now: () => NOW };

function recordingLogger() {
  const lines: string[] = [];
  const logger: Logger = {
    info: (message) => lines.push(`info ${message}`),
    warn: (message) => lines.push(`warn ${message}`),
    error: (message) => lines.push(`error ${message}`),
  };
  return { logger, lines };
}

/** A step whose runs stay pending until released, to observe overlap. */
function gatedStep(name = 'gated') {
  const runs: Date[] = [];
  const gates: (() => void)[] = [];
  const step: WorkerStep = {
    name,
    run: (now) => {
      runs.push(now);
      return new Promise<void>((resolve) => gates.push(resolve));
    },
  };
  return { step, runs, release: () => gates.shift()?.() };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('tick', () => {
  it('runs every step in order with the clock time', async () => {
    const order: string[] = [];
    const steps = ['a', 'b', 'c'].map((name) => ({
      name,
      run: (now: Date) => {
        order.push(`${name}@${now.toISOString()}`);
        return Promise.resolve();
      },
    }));
    const worker = createWorker({ steps, clock, logger: recordingLogger().logger });

    await worker.tick();

    expect(order).toEqual(['a', 'b', 'c'].map((name) => `${name}@${NOW.toISOString()}`));
  });

  it('logs a failing step and still runs the next one', async () => {
    const { logger, lines } = recordingLogger();
    const ran: string[] = [];
    const worker = createWorker({
      clock,
      logger,
      steps: [
        { name: 'broken', run: () => Promise.reject(new Error('database is down')) },
        { name: 'next', run: () => Promise.resolve(ran.push('next')) },
      ],
    });

    await expect(worker.tick()).resolves.toBeUndefined();

    expect(ran).toEqual(['next']);
    expect(lines).toEqual(['error Worker step failed: broken']);
  });

  it('never overlaps: a tick asked for during another one joins it', async () => {
    const gated = gatedStep();
    const worker = createWorker({ steps: [gated.step], clock, logger: recordingLogger().logger });

    const first = worker.tick();
    const second = worker.tick();
    await settle();
    expect(gated.runs).toHaveLength(1);

    gated.release();
    await Promise.all([first, second]);
    expect(gated.runs).toHaveLength(1);
  });
});

describe('start and stop', () => {
  it('ticks at once, then pollIntervalMs after each tick has finished', async () => {
    const gated = gatedStep();
    const worker = createWorker({
      steps: [gated.step],
      clock,
      logger: recordingLogger().logger,
      pollIntervalMs: 1000,
    });

    worker.start();
    await settle();
    expect(gated.runs).toHaveLength(1);

    // A slow tick: no second tick while it runs, however long it takes.
    await vi.advanceTimersByTimeAsync(5000);
    expect(gated.runs).toHaveLength(1);

    gated.release();
    await vi.advanceTimersByTimeAsync(999);
    expect(gated.runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(gated.runs).toHaveLength(2);

    gated.release();
    await worker.stop();
  });

  it('starting twice schedules one loop', async () => {
    let runs = 0;
    const worker = createWorker({
      steps: [{ name: 'count', run: () => Promise.resolve((runs += 1)) }],
      clock,
      logger: recordingLogger().logger,
      pollIntervalMs: 1000,
    });

    worker.start();
    worker.start();
    await vi.advanceTimersByTimeAsync(3500);

    expect(runs).toBe(4); // at 0, 1000, 2000, 3000
    await worker.stop();
  });

  it('stop waits for the running tick, then nothing more runs', async () => {
    const gated = gatedStep();
    const worker = createWorker({
      steps: [gated.step],
      clock,
      logger: recordingLogger().logger,
      pollIntervalMs: 1000,
    });
    worker.start();
    await settle();

    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await settle();
    expect(stopped).toBe(false);

    gated.release();
    await stopping;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(gated.runs).toHaveLength(1);
  });

  it('stop gives up after stopTimeoutMs if a tick hangs', async () => {
    const { logger, lines } = recordingLogger();
    const gated = gatedStep();
    const worker = createWorker({
      steps: [gated.step],
      clock,
      logger,
      pollIntervalMs: 1000,
      stopTimeoutMs: 3000,
    });
    worker.start();
    await settle();

    let stopped = false;
    void worker.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(2999);
    expect(stopped).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(stopped).toBe(true);
    expect(lines).toContain('warn Worker stop timed out; a tick was still running');
  });

  it('a stopped worker does not tick again, even when asked', async () => {
    let runs = 0;
    const worker = createWorker({
      steps: [{ name: 'count', run: () => Promise.resolve((runs += 1)) }],
      clock,
      logger: recordingLogger().logger,
    });

    await worker.stop();
    worker.start();
    await worker.tick();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(runs).toBe(0);
  });
});
