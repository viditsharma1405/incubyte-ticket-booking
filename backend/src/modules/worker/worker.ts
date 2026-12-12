import type { Clock } from '../../shared/clock/clock.js';
import type { Logger } from '../../shared/logger.js';

/** One bounded unit of background work, run once per tick with the tick's "now". */
export interface WorkerStep {
  name: string;
  run(now: Date): Promise<unknown>;
}

export interface Worker {
  /** Runs every step once, in order. A failing step is logged; the next step still runs. */
  tick(): Promise<void>;
}

/**
 * The in-process background worker (ADR-023). It holds no business rules: each step belongs to
 * a module (waitlist, notifications), and all state lives in PostgreSQL, so a restart loses
 * nothing and several instances can run side by side.
 */
export function createWorker({
  steps,
  clock,
  logger,
}: {
  steps: WorkerStep[];
  clock: Clock;
  logger: Logger;
}): Worker {
  return {
    async tick() {
      for (const step of steps) {
        try {
          await step.run(clock.now());
        } catch (error) {
          // Never thrown to the caller: the API keeps serving whatever the worker hits.
          logger.error(`Worker step failed: ${step.name}`, error);
        }
      }
    },
  };
}
