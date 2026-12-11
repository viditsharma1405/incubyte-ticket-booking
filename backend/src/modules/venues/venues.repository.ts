import type { Venue } from '../../generated/prisma/client.js';
import type { Database } from '../../shared/db/prisma.js';
import type { Transaction } from '../../shared/db/transaction.js';
import type { NewVenueInput } from './venues.schemas.js';

export type VenueRecord = Venue;

export interface VenuesRepository {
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
