import type { Venue } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';
import { VENUE_TIME_ZONE } from './venues.rules.js';
import type { NewVenueInput } from './venues.schemas.js';

export type VenueRecord = Venue;

export interface VenueOption {
  id: string;
  name: string;
  city: string;
  occupied: boolean;
}

export interface VenuesRepository {
  /**
   * Active venues, by city then name. With `startsAt`, `occupied` tells whether an active event
   * other than `excludeEventId` is at the venue on that date in India, using the same expression
   * as the unique index events_venue_day_key.
   */
  listActive(db: Database, startsAt?: Date, excludeEventId?: string): Promise<VenueOption[]>;
  findById(tx: Transaction | Database, id: string): Promise<VenueRecord | null>;
  /**
   * The venue with this name and city (ignoring case; both already normalised), inserted if
   * missing. INSERT ... ON CONFLICT DO NOTHING on the unique index venues_name_city_key, so
   * concurrent requests adding the same venue end with one row: a second insert waits for the
   * first transaction and then finds its row.
   */
  findOrCreate(tx: Transaction, venue: NewVenueInput): Promise<VenueRecord>;
}

export function createVenuesRepository(): VenuesRepository {
  return {
    listActive: (db, startsAt, excludeEventId) =>
      db.$queryRaw<VenueOption[]>`
        SELECT v.id, v.name, v.city,
               EXISTS (
                 SELECT 1 FROM events e
                 WHERE e.venue_id = v.id
                   AND e.deleted_at IS NULL
                   AND (e.starts_at AT TIME ZONE ${VENUE_TIME_ZONE})::date
                     = (${startsAt ?? null}::timestamptz AT TIME ZONE ${VENUE_TIME_ZONE})::date
                   AND e.id IS DISTINCT FROM ${excludeEventId ?? null}::uuid
               ) AS occupied
        FROM venues v
        WHERE v.is_active
        ORDER BY v.city, v.name, v.id`,

    findById: (tx, id) => tx.venue.findUnique({ where: { id } }),

    async findOrCreate(tx, { name, city }) {
      await tx.$executeRaw`
        INSERT INTO venues (name, city) VALUES (${name}, ${city}) ON CONFLICT DO NOTHING`;
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM venues WHERE lower(name) = lower(${name}) AND lower(city) = lower(${city})`;
      return tx.venue.findUniqueOrThrow({ where: { id: row!.id } });
    },
  };
}
