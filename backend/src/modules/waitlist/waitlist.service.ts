import type { UserRole } from '../../generated/prisma/enums.js';
import type { Clock } from '../../shared/clock/clock.js';
import { violatedUniqueIndex } from '../../shared/db/errors.js';
import type { Database } from '../../shared/db/prisma.js';
import { inTransaction } from '../../shared/db/transaction.js';
import type { InventoryRepository } from '../inventory/index.js';
import type { WaitlistRecord, WaitlistRepository } from './waitlist.repository.js';
import {
  alreadyOnWaitlist,
  assertCanJoin,
  assertCanLeave,
  waitlistEntryNotFound,
} from './waitlist.rules.js';

/** An entry plus what the caller may know about it (api-design 7c). */
export interface WaitlistView {
  entry: WaitlistRecord;
  /** Customer queue position for a customer's waiting entry; null otherwise. */
  position: number | null;
  /** True for customer accounts: admins can't book, so they are never notified (AMB-36). */
  notificationEligible: boolean;
}

export interface Caller {
  id: string;
  role: UserRole;
}

export interface WaitlistService {
  join(caller: Caller, eventId: string): Promise<WaitlistView>;
  listMine(caller: Caller): Promise<WaitlistView[]>;
  leave(caller: Caller, entryId: string): Promise<void>;
}

export function createWaitlistService({
  db,
  waitlist,
  inventory,
  clock,
  maxActiveEntries,
}: {
  db: Database;
  waitlist: WaitlistRepository;
  inventory: InventoryRepository;
  clock: Clock;
  maxActiveEntries: number;
}): WaitlistService {
  const isCustomer = (caller: Caller) => caller.role === 'user';

  function view(
    entry: WaitlistRecord,
    caller: Caller,
    positions: Map<string, number>,
  ): WaitlistView {
    return {
      entry,
      position: isCustomer(caller) ? (positions.get(entry.id) ?? null) : null,
      notificationEligible: isCustomer(caller),
    };
  }

  return {
    // Lock the event row first (ADR-024): joins are ordered against cancellations and add-seats,
    // so a join can't miss the seats coming back, nor join while seats are on sale.
    async join(caller, eventId) {
      try {
        return await inTransaction(db, async (tx) => {
          const event = await inventory.lockEvent(tx, eventId);
          const now = clock.now();
          assertCanJoin({
            event,
            now,
            alreadyActive: await waitlist.hasActive(tx, eventId, caller.id),
            activeEntries: await waitlist.countActive(tx, caller.id),
            maxActiveEntries,
          });
          const entry = await waitlist.create(tx, { eventId, userId: caller.id, joinedAt: now });
          return view(entry, caller, await waitlist.positions(tx, [entry.id]));
        });
      } catch (error) {
        // The unique index decides if two joins by the same account race (EC-WL-05).
        if (violatedUniqueIndex(error) === 'waitlist_entries_active_key') throw alreadyOnWaitlist();
        throw error;
      }
    },

    async listMine(caller) {
      const entries = await waitlist.listForUser(caller.id);
      const waiting = entries.filter((entry) => entry.status === 'waiting').map((e) => e.id);
      const positions = isCustomer(caller)
        ? await waitlist.positions(db, waiting)
        : new Map<string, number>();
      return entries.map((entry) => view(entry, caller, positions));
    },

    // Lock order event -> entry, like every other waitlist write (ADR-024).
    async leave(caller, entryId) {
      const eventId = await waitlist.findEventId(entryId);
      if (!eventId) throw waitlistEntryNotFound();
      await inTransaction(db, async (tx) => {
        await inventory.lockEvent(tx, eventId);
        const entry = await waitlist.lockEntry(tx, entryId);
        assertCanLeave({ entry, userId: caller.id });
        const now = clock.now();
        await waitlist.markLeft(tx, entryId, now);
        // A notified customer leaving ends the window: the next customer may be notified.
        if (entry!.status === 'notified') {
          await waitlist.requestProcessing(tx, eventId, now, 'notified_user_left');
        }
      });
    },
  };
}
