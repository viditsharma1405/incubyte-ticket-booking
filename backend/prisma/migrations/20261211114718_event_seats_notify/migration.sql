-- Live seat counts (ADR-022): announce every change to an event's seats or its removal.
-- NOTIFY is transactional: listeners hear it only after the transaction commits, and never
-- for one that rolls back. Notifications arrive in commit order.
CREATE FUNCTION notify_event_seats() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.seats_available IS DISTINCT FROM OLD.seats_available
     OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    PERFORM pg_notify(
      'event_seats',
      json_build_object(
        'id', NEW.id,
        'seatsAvailable', NEW.seats_available,
        'removed', NEW.deleted_at IS NOT NULL
      )::text
    );
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER events_notify_seats
AFTER UPDATE OF seats_available, deleted_at ON events
FOR EACH ROW EXECUTE FUNCTION notify_event_seats();
