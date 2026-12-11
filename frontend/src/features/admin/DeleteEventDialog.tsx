import { useState } from 'react';
import { deleteEvent } from '../../api/events';
import type { TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { errorMessage } from '../../lib/errors';

/** Soft delete (ADR-006): bookings stay confirmed and the code stays reserved. */
export function DeleteEventDialog({
  event,
  onClose,
  onDeleted,
}: {
  event: TicketEvent;
  onClose: () => void;
  onDeleted: (event: TicketEvent) => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setSubmitting(true);
    setError(null);
    try {
      await deleteEvent(event.id);
      onDeleted(event);
    } catch (failure) {
      setError(errorMessage(failure));
      setSubmitting(false);
    }
  }

  return (
    <Modal title={`Delete ${event.name}?`} onClose={onClose}>
      <p className="text-night-300">
        The event disappears from the catalogue and can no longer be booked. Existing bookings stay
        valid: customers see it as “Event removed” and can still cancel before the start time. The
        code <span className="font-mono">{event.code}</span> stays reserved.
      </p>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Keep event
        </Button>
        <Button
          variant="danger"
          loading={submitting}
          loadingLabel="Deleting…"
          onClick={() => void confirm()}
        >
          Delete event
        </Button>
      </div>
    </Modal>
  );
}
