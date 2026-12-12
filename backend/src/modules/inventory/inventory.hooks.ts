import type { Transaction } from '../../shared/db/transaction.js';

/**
 * Called inside the add-seats transaction, after the increase and while the event row is still
 * locked (ADR-024). Owned here so inventory knows no other module: app.ts plugs in the waitlist.
 */
export interface InventoryHooks {
  afterSeatsAdded(tx: Transaction, eventId: string, now: Date): Promise<void>;
}

export const noInventoryHooks: InventoryHooks = { afterSeatsAdded: () => Promise.resolve() };
