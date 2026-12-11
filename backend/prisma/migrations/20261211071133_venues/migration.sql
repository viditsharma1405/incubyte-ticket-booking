-- Venues and "one event per venue per calendar date" (ADR-019).
-- Hand-written on top of `prisma migrate diff`: CHECK constraints, expression indexes, the
-- curated venue list and the move of existing free-text venues are not expressible in Prisma.

-- Checked first, before anything changes: stop with a clear message rather than guess which
-- of two clashing events (same venue text, same date in India) should move.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "events"
    WHERE "deleted_at" IS NULL
    GROUP BY lower(regexp_replace(btrim("venue"), '\s+', ' ', 'g')),
             ("starts_at" AT TIME ZONE 'Asia/Kolkata')::date
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Two active events share a venue on the same date (India time). Move or delete one, then run the migration again.';
  END IF;
END $$;

-- CreateTable
CREATE TABLE "venues" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(150) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_predefined" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "venues_pkey" PRIMARY KEY ("id")
);

-- Stored trimmed, with single spaces and not blank, so that the unique index below compares
-- normalised values: "  Wankhede   Stadium " and "wankhede stadium" are the same venue.
ALTER TABLE "venues"
  ADD CONSTRAINT "venues_name_normalized_chk"
    CHECK (name <> '' AND name = regexp_replace(btrim(name), '\s+', ' ', 'g')),
  ADD CONSTRAINT "venues_city_normalized_chk"
    CHECK (city <> '' AND city = regexp_replace(btrim(city), '\s+', ' ', 'g'));

CREATE UNIQUE INDEX "venues_name_city_key" ON "venues" (lower("name"), lower("city"));

-- Curated list of well-known Indian venues (stadiums, convention centres, auditoriums,
-- concert grounds). Same-named venues in different cities are distinct.
INSERT INTO "venues" ("name", "city", "is_predefined") VALUES
  ('Narendra Modi Stadium', 'Ahmedabad', true),
  ('Wankhede Stadium', 'Mumbai', true),
  ('Eden Gardens', 'Kolkata', true),
  ('M. A. Chidambaram Stadium', 'Chennai', true),
  ('M. Chinnaswamy Stadium', 'Bengaluru', true),
  ('Arun Jaitley Stadium', 'New Delhi', true),
  ('Jawaharlal Nehru Stadium', 'New Delhi', true),
  ('Jawaharlal Nehru Stadium', 'Kochi', true),
  ('DY Patil Stadium', 'Navi Mumbai', true),
  ('Rajiv Gandhi International Cricket Stadium', 'Hyderabad', true),
  ('Salt Lake Stadium', 'Kolkata', true),
  ('Sawai Mansingh Stadium', 'Jaipur', true),
  ('Indira Gandhi Arena', 'New Delhi', true),
  ('Gachibowli Indoor Stadium', 'Hyderabad', true),
  ('Bharat Mandapam', 'New Delhi', true),
  ('Yashobhoomi Convention Centre', 'New Delhi', true),
  ('Jio World Convention Centre', 'Mumbai', true),
  ('Bangalore International Exhibition Centre', 'Bengaluru', true),
  ('Hyderabad International Convention Centre', 'Hyderabad', true),
  ('Biswa Bangla Convention Centre', 'Kolkata', true),
  ('Mahatma Mandir Convention Centre', 'Gandhinagar', true),
  ('NCPA Jamshed Bhabha Theatre', 'Mumbai', true),
  ('Siri Fort Auditorium', 'New Delhi', true),
  ('Kamani Auditorium', 'New Delhi', true),
  ('Shanmukhananda Hall', 'Mumbai', true),
  ('Chowdiah Memorial Hall', 'Bengaluru', true),
  ('The Music Academy', 'Chennai', true),
  ('Royal Opera House', 'Mumbai', true),
  ('Jio World Garden', 'Mumbai', true),
  ('Mahalaxmi Racecourse', 'Mumbai', true);

-- Existing events keep their venue: each distinct free-text venue becomes a custom venue whose
-- city is not known ('Unspecified'; an admin can move the event to a listed venue).
ALTER TABLE "events" ADD COLUMN "venue_id" UUID;

INSERT INTO "venues" ("name", "city")
SELECT DISTINCT ON (lower(regexp_replace(btrim(venue), '\s+', ' ', 'g')))
       regexp_replace(btrim(venue), '\s+', ' ', 'g'), 'Unspecified'
FROM "events"
ORDER BY lower(regexp_replace(btrim(venue), '\s+', ' ', 'g'));

UPDATE "events" e
SET "venue_id" = v.id
FROM "venues" v
WHERE v.city = 'Unspecified'
  AND lower(v.name) = lower(regexp_replace(btrim(e.venue), '\s+', ' ', 'g'));

-- AlterTable
ALTER TABLE "events" ALTER COLUMN "venue_id" SET NOT NULL;
ALTER TABLE "events" DROP COLUMN "venue";

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_venue_id_fkey" FOREIGN KEY ("venue_id") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- One active event per venue per calendar date in India (Asia/Kolkata, no daylight saving).
-- Deleted events free the date. The unique index decides concurrent requests atomically.
-- Also serves the foreign key (venue_id leads).
CREATE UNIQUE INDEX "events_venue_day_key"
  ON "events" ("venue_id", (("starts_at" AT TIME ZONE 'Asia/Kolkata')::date))
  WHERE "deleted_at" IS NULL;
