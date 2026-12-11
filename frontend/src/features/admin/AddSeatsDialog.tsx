import { useState, type FormEvent } from 'react';
import { addSeats } from '../../api/events';
import type { TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { detailedErrorMessage } from '../../lib/errors';

function validateSeats(value: string): string | null {
  if (!/^\d+$/.test(value.trim())) return 'Enter a whole number of seats.';
  if (Number(value) < 1) return 'Add at least 1 seat.';
  return null;
}

export function AddSeatsDialog({
  event,
  onClose,
  onAdded,
}: {
  event: TicketEvent;
  onClose: () => void;
  onAdded: (event: TicketEvent) => void;
}) {
  const [seats, setSeats] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const problem = validateSeats(seats);
    setFieldError(problem);
    if (problem) return;
    setSubmitting(true);
    setServerError(null);
    try {
      onAdded(await addSeats(event.id, Number(seats)));
    } catch (error) {
      setServerError(detailedErrorMessage(error));
      setSubmitting(false);
    }
  }

  return (
    <Modal title={`Add seats to ${event.name}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {serverError && <Alert>{serverError}</Alert>}
        <TextField
          label="Seats to add"
          type="number"
          inputMode="numeric"
          min={1}
          value={seats}
          onChange={(e) => setSeats(e.target.value)}
          error={fieldError ?? undefined}
          hint={`Currently ${event.seatsAvailable} available.`}
        />
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting} loadingLabel="Adding…">
            Add seats
          </Button>
        </div>
      </form>
    </Modal>
  );
}
