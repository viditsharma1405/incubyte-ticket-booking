import type { Clock } from '../../shared/clock/clock.js';
import type { Logger } from '../../shared/logger.js';

/** One bounded unit of background work, run once per tick with the tick's "now". */
export interface WorkerStep {
  name: string;
  run(now: Date): Promise<unknown>;
}

export interface Worker {
  /**
   * Runs every step once, in order. A failing step is logged; the next step still runs. Never
   * overlaps: asked for while a tick runs, it returns that tick. Does nothing once stopped.
   */
  tick(): Promise<void>;
  /** Ticks now, then pollIntervalMs after each tick has finished. Idempotent. */
  start(): void;
  /** No new ticks; waits for a running one, at most stopTimeoutMs. Never rejects. */
  stop(): Promise<void>;
}

/**
 * The in-process background worker (ADR-023). It holds no business rules: each step belongs to
 * a module (waitlist, notifications), and all state lives in PostgreSQL, so a restart loses
 * nothing and several instances can run side by side. Scheduling is a setTimeout chain, so a
 * slow tick delays the next one instead of piling up.
 */
export function createWorker({
  steps,
  clock,
  logger,
  pollIntervalMs = 5000,
  stopTimeoutMs = 5000,
}: {
  steps: WorkerStep[];
  clock: Clock;
  logger: Logger;
  pollIntervalMs?: number;
  stopTimeoutMs?: number;
}): Worker {
  let running: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;
  let started = false;
  let stopped = false;

  async function runSteps(): Promise<void> {
    for (const step of steps) {
      if (stopped) return;
      try {
        await step.run(clock.now());
      } catch (error) {
        // Never thrown to the caller: the API keeps serving whatever the worker hits.
        logger.error(`Worker step failed: ${step.name}`, error);
      }
    }
  }

  function tick(): Promise<void> {
    if (stopped) return Promise.resolve();
    running ??= runSteps().finally(() => {
      running = null;
    });
    return running;
  }

  function loop(): void {
    timer = null;
    void tick().then(() => {
      if (!stopped) timer = setTimeout(loop, pollIntervalMs);
    });
  }

  return {
    tick,

    start() {
      if (started || stopped) return;
      started = true;
      loop();
    },

    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (!running) return;
      let giveUp: NodeJS.Timeout | undefined;
      const timedOut = new Promise<'timeout'>((resolve) => {
        giveUp = setTimeout(() => resolve('timeout'), stopTimeoutMs);
      });
      const result = await Promise.race([running, timedOut]);
      clearTimeout(giveUp);
      if (result === 'timeout') logger.warn('Worker stop timed out; a tick was still running');
    },
  };
}
