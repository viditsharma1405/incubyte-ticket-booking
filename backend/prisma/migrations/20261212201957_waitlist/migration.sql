-- V2 Phase 11: FIFO waitlist and transactional notification outbox (ADR-023, ADR-024).
-- Generated with `prisma migrate diff`, then edited by hand: `seq` is an identity column (the
-- durable FIFO order, never set by the application) and the CHECK constraints below, which Prisma
-- cannot express. Only adds objects: existing tables, columns and constraints are unchanged.

-- CreateEnum
CREATE TYPE "waitlist_status" AS ENUM ('waiting', 'notified', 'booked', 'expired', 'left', 'closed');

-- CreateEnum
CREATE TYPE "waitlist_wakeup_reason" AS ENUM ('seats_released', 'seats_added', 'notified_user_booked', 'notified_user_left');

-- CreateEnum
CREATE TYPE "notification_kind" AS ENUM ('waitlist_tickets_available');

-- CreateEnum
CREATE TYPE "notification_status" AS ENUM ('pending', 'sending', 'sent', 'failed', 'skipped');

-- CreateEnum
CREATE TYPE "notification_outcome" AS ENUM ('sent', 'retryable_error', 'permanent_error', 'skipped');

-- CreateTable
CREATE TABLE "waitlist_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seq" BIGINT GENERATED ALWAYS AS IDENTITY,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "waitlist_status" NOT NULL DEFAULT 'waiting',
    "joined_at" TIMESTAMPTZ(3) NOT NULL,
    "notified_at" TIMESTAMPTZ(3),
    "notification_expires_at" TIMESTAMPTZ(3),
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "waitlist_wakeups" (
    "event_id" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" "waitlist_wakeup_reason" NOT NULL,

    CONSTRAINT "waitlist_wakeups_pkey" PRIMARY KEY ("event_id")
);

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" "notification_kind" NOT NULL,
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "waitlist_entry_id" UUID,
    "dedupe_key" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "notification_status" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL,
    "locked_until" TIMESTAMPTZ(3),
    "skip_reason" VARCHAR(50),
    "last_error_code" VARCHAR(100),
    "provider_message_id" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_attempts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "outbox_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3) NOT NULL,
    "outcome" "notification_outcome" NOT NULL,
    "error_code" VARCHAR(100),
    "http_status" INTEGER,
    "provider_message_id" VARCHAR(100),

    CONSTRAINT "notification_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_seq_key" ON "waitlist_entries"("seq");

-- CreateIndex
CREATE INDEX "waitlist_entries_fifo_idx" ON "waitlist_entries"("event_id", "seq") WHERE (status = 'waiting');

-- CreateIndex
CREATE INDEX "waitlist_entries_expiry_idx" ON "waitlist_entries"("notification_expires_at") WHERE (status = 'notified');

-- CreateIndex
CREATE INDEX "waitlist_entries_user_idx" ON "waitlist_entries"("user_id", "joined_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_active_key" ON "waitlist_entries"("event_id", "user_id") WHERE (status = ANY (ARRAY['waiting'::waitlist_status, 'notified'::waitlist_status]));

-- CreateIndex
CREATE UNIQUE INDEX "waitlist_entries_window_key" ON "waitlist_entries"("event_id") WHERE (status = 'notified');

-- CreateIndex
CREATE UNIQUE INDEX "notification_outbox_dedupe_key" ON "notification_outbox"("dedupe_key");

-- CreateIndex
CREATE INDEX "notification_outbox_due_idx" ON "notification_outbox"("next_attempt_at") WHERE (status = 'pending');

-- CreateIndex
CREATE INDEX "notification_outbox_lease_idx" ON "notification_outbox"("locked_until") WHERE (status = 'sending');

-- CreateIndex
CREATE INDEX "notification_outbox_user_idx" ON "notification_outbox"("user_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notification_attempts_outbox_attempt_key" ON "notification_attempts"("outbox_id", "attempt_no");

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "waitlist_wakeups" ADD CONSTRAINT "waitlist_wakeups_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_waitlist_entry_id_fkey" FOREIGN KEY ("waitlist_entry_id") REFERENCES "waitlist_entries"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_outbox_id_fkey" FOREIGN KEY ("outbox_id") REFERENCES "notification_outbox"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- CHECK constraints (hand-written).
ALTER TABLE "waitlist_entries"
  -- waiting: not notified, not resolved
  ADD CONSTRAINT "waitlist_entries_waiting_chk" CHECK (
    status <> 'waiting'
    OR (notified_at IS NULL AND notification_expires_at IS NULL AND resolved_at IS NULL)),
  -- notified: an open window that ends after it starts
  ADD CONSTRAINT "waitlist_entries_notified_chk" CHECK (
    status <> 'notified'
    OR (notified_at IS NOT NULL AND notification_expires_at IS NOT NULL
        AND notification_expires_at > notified_at AND resolved_at IS NULL)),
  -- final states, and only they, are resolved
  ADD CONSTRAINT "waitlist_entries_resolved_chk" CHECK (
    (status IN ('booked', 'expired', 'left', 'closed')) = (resolved_at IS NOT NULL)),
  -- only a notified entry can expire
  ADD CONSTRAINT "waitlist_entries_expired_chk" CHECK (status <> 'expired' OR notified_at IS NOT NULL),
  -- a window always has both ends
  ADD CONSTRAINT "waitlist_entries_window_pair_chk" CHECK (
    (notified_at IS NULL) = (notification_expires_at IS NULL));

ALTER TABLE "notification_outbox"
  ADD CONSTRAINT "notification_outbox_dedupe_key_chk" CHECK (length(trim(dedupe_key)) > 0),
  ADD CONSTRAINT "notification_outbox_attempts_chk" CHECK (attempts BETWEEN 0 AND 20),
  ADD CONSTRAINT "notification_outbox_sent_chk" CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  ADD CONSTRAINT "notification_outbox_lease_chk" CHECK (status <> 'sending' OR locked_until IS NOT NULL),
  ADD CONSTRAINT "notification_outbox_skip_chk" CHECK (status <> 'skipped' OR skip_reason IS NOT NULL),
  -- each kind carries the reference it needs
  ADD CONSTRAINT "notification_outbox_waitlist_ref_chk" CHECK (
    kind <> 'waitlist_tickets_available' OR waitlist_entry_id IS NOT NULL);

ALTER TABLE "notification_attempts"
  ADD CONSTRAINT "notification_attempts_attempt_no_chk" CHECK (attempt_no >= 1),
  ADD CONSTRAINT "notification_attempts_http_status_chk" CHECK (http_status BETWEEN 100 AND 599);
