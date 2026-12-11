import type { Database } from '../../src/shared/db/prisma.js';

/** A venue from the curated list loaded by the migration (ADR-019). */
export function listedVenue(db: Database, name: string, city: string) {
  return db.venue.findFirstOrThrow({ where: { name, city, isPredefined: true } });
}

let counter = 0;

/** A custom venue, as an admin would add it; names are unique unless given. */
export function createVenue(
  db: Database,
  overrides: Partial<{ name: string; city: string; isActive: boolean }> = {},
) {
  counter += 1;
  return db.venue.create({
    data: { name: `Test Hall ${counter}`, city: 'Testpur', ...overrides },
  });
}

/** Custom (admin-added) venues whose name matches, ignoring case. */
export function customVenuesNamed(db: Database, name: string) {
  return db.venue.findMany({
    where: { isPredefined: false, name: { equals: name, mode: 'insensitive' } },
  });
}
