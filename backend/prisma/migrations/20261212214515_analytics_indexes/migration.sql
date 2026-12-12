-- Phase 13, admin analytics (ADR-026). Index-only migration: no table, column, constraint or row
-- changes. Chosen from EXPLAIN ANALYZE plans of the analytics queries (docs/database-design.md 8b):
-- bookings made in a range filter on booked_at; cancellations made filter on cancelled_at, which is
-- set only on cancelled bookings, hence the partial index. The existing
-- bookings_user_id_booked_at_idx leads with user_id and cannot serve a range over all users.
-- Plain CREATE INDEX briefly blocks writes to bookings while it builds (sub-second at this scale).

-- CreateIndex
CREATE INDEX "bookings_booked_at_idx" ON "bookings"("booked_at");

-- CreateIndex
CREATE INDEX "bookings_cancelled_at_idx" ON "bookings"("cancelled_at") WHERE (cancelled_at IS NOT NULL);
