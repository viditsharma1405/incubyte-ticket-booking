-- Phase 14, live waitlist updates (ADR-028): announce every change to a waitlist entry, like
-- events_notify_seats does for seats (ADR-022). The payload is ids only (no status, no email);
-- each live stream reloads its own account's entries when a change concerns it. NOTIFY is
-- transactional: heard only after commit, never for a rollback. No table or constraint changes.
CREATE FUNCTION notify_waitlist_entry() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify(
    'waitlist_entries',
    json_build_object('eventId', NEW.event_id, 'userId', NEW.user_id)::text
  );
  RETURN NULL;
END;
$$;

CREATE TRIGGER waitlist_entries_notify
AFTER INSERT OR UPDATE ON waitlist_entries
FOR EACH ROW EXECUTE FUNCTION notify_waitlist_entry();
