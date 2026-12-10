-- CreateEnum
CREATE TYPE "user_role" AS ENUM ('user', 'admin');

-- CreateEnum
CREATE TYPE "event_category" AS ENUM ('concert', 'conference', 'sports', 'theatre');

-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('confirmed', 'cancelled');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "user_role" NOT NULL DEFAULT 'user',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "venue" VARCHAR(150) NOT NULL,
    "category" "event_category" NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ticket_price" DECIMAL(10,2) NOT NULL,
    "seats_available" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "tickets" INTEGER NOT NULL,
    "unit_price" DECIMAL(10,2) NOT NULL,
    "total_price" DECIMAL(16,2) NOT NULL,
    "status" "booking_status" NOT NULL DEFAULT 'confirmed',
    "booked_at" TIMESTAMPTZ(3) NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3),

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "events_code_key" ON "events"("code");

-- CreateIndex
CREATE INDEX "events_upcoming_idx" ON "events"("starts_at") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "events_category_starts_at_idx" ON "events"("category", "starts_at") WHERE (deleted_at IS NULL);

-- CreateIndex
CREATE INDEX "bookings_user_id_booked_at_idx" ON "bookings"("user_id", "booked_at" DESC);

-- CreateIndex
CREATE INDEX "bookings_event_id_status_idx" ON "bookings"("event_id", "status");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------------------------------------------------------------------------
-- CHECK constraints (hand-written: Prisma cannot express them).
-- See docs/database-design.md §3 and ADR-005, ADR-006, ADR-015.
-- ---------------------------------------------------------------------------

-- users
ALTER TABLE "users"
  ADD CONSTRAINT "users_email_lowercase_chk" CHECK (email = lower(email)),
  ADD CONSTRAINT "users_name_not_blank_chk" CHECK (length(trim(name)) > 0);

-- events
ALTER TABLE "events"
  ADD CONSTRAINT "events_code_format_chk" CHECK (code ~ '^[A-Z0-9-]{2,30}$'),
  ADD CONSTRAINT "events_name_not_blank_chk" CHECK (length(trim(name)) > 0),
  ADD CONSTRAINT "events_venue_not_blank_chk" CHECK (length(trim(venue)) > 0),
  ADD CONSTRAINT "events_ticket_price_chk" CHECK (ticket_price >= 0),
  -- Lower bound: oversell backstop. Upper bound: ceiling for MAX_SEATS_PER_EVENT (ADR-015).
  ADD CONSTRAINT "events_seats_available_chk" CHECK (seats_available BETWEEN 0 AND 1000000000);

-- bookings
ALTER TABLE "bookings"
  -- 1 is the assessment rule; 1 000 000 is the ceiling for MAX_TICKETS_PER_BOOKING (ADR-015).
  ADD CONSTRAINT "bookings_tickets_chk" CHECK (tickets BETWEEN 1 AND 1000000),
  ADD CONSTRAINT "bookings_unit_price_chk" CHECK (unit_price >= 0),
  -- The stored total can never drift from the price snapshot (ADR-005).
  ADD CONSTRAINT "bookings_total_price_chk" CHECK (total_price = unit_price * tickets),
  -- A cancelled booking always has a cancellation time; a confirmed one never does.
  ADD CONSTRAINT "bookings_cancelled_at_chk" CHECK ((status = 'cancelled') = (cancelled_at IS NOT NULL));
