import { useState } from 'react';
import { cancelBooking } from '../../api/bookings';
import type { Booking } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { errorMessage } from '../../lib/errors';
import { formatMoney } from '../../lib/money';

export function CancelDialog({
  booking,
  onClose,
  onCancelled,
  onFailed,
}: {
  booking: Booking;
  onClose: () => void;
  onCancelled: (booking: Booking) => void;
  onFailed: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    setSubmitting(true);
    setError(null);
    try {
      onCancelled(await cancelBooking(booking.id));
    } catch (failure) {
      setError(errorMessage(failure));
      setSubmitting(false);
      onFailed();
    }
  }

  return (
    <Modal title="Cancel this booking?" onClose={onClose}>
      <p className="text-night-300">
        <strong className="text-night-100">{booking.event.name}</strong> ·{' '}
        {booking.tickets === 1 ? '1 ticket' : `${booking.tickets} tickets`} ·{' '}
        {formatMoney(booking.totalPrice)}
      </p>
      <p className="mt-2 text-sm text-night-400">
        Your seats go straight back on sale for someone else. This can't be undone.
      </p>
      {error && (
        <div className="mt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      <div className="mt-6 flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Keep my seats
        </Button>
        <Button
          variant="danger"
          loading={submitting}
          loadingLabel="Cancelling…"
          onClick={() => void confirm()}
        >
          Yes, cancel
        </Button>
      </div>
    </Modal>
  );
}
