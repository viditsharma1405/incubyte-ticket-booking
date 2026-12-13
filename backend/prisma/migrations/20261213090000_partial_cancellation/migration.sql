-- Phase 14, partial cancellation (ADR-027). Bookings keep what was booked (tickets, unit_price,
-- total_price); cancelled_tickets counts what was cancelled, and booking_cancellations records each
-- cancellation, whole or partial. A booking is 'cancelled' exactly when every ticket is.

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN "cancelled_tickets" INTEGER NOT NULL DEFAULT 0;

-- Backfill: every booking cancelled before this migration was cancelled whole.
UPDATE "bookings" SET "cancelled_tickets" = "tickets" WHERE "status" = 'cancelled';

ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_cancelled_tickets_chk" CHECK (cancelled_tickets BETWEEN 0 AND tickets),
  ADD CONSTRAINT "bookings_cancelled_status_chk"
    CHECK ((status = 'cancelled') = (cancelled_tickets = tickets));

-- CreateTable
CREATE TABLE "booking_cancellations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "booking_id" UUID NOT NULL,
    "tickets" INTEGER NOT NULL,
    "cancelled_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_cancellations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "booking_cancellations_tickets_chk" CHECK (tickets >= 1)
);

-- AddForeignKey
ALTER TABLE "booking_cancellations" ADD CONSTRAINT "booking_cancellations_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Backfill: one history row per whole cancellation made before this migration.
INSERT INTO "booking_cancellations" ("booking_id", "tickets", "cancelled_at")
SELECT "id", "tickets", "cancelled_at" FROM "bookings" WHERE "status" = 'cancelled';

-- CreateIndex
CREATE INDEX "booking_cancellations_booking_id_cancelled_at_idx" ON "booking_cancellations"("booking_id", "cancelled_at");

-- CreateIndex
CREATE INDEX "booking_cancellations_cancelled_at_idx" ON "booking_cancellations"("cancelled_at");

-- Analytics now reads cancellation times from booking_cancellations (Phase 13's index is unused).
DROP INDEX "bookings_cancelled_at_idx";
