import { useId, useState } from 'react';
import { cancelBooking } from '../../api/bookings';
import type { Booking } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { FieldShell } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { errorMessage } from '../../lib/errors';
import { estimateTotal, formatMoney } from '../../lib/money';

const ticketsText = (n: number) => (n === 1 ? '1 ticket' : `${n} tickets`);

/** The typed count, if it is a whole number from 1 to `left`; otherwise null. */
function validCount(typed: string, left: number): number | null {
  if (!/^\d+$/.test(typed)) return null;
  const count = Number(typed);
  return count >= 1 && count <= left ? count : null;
}

/**
 * Cancels some or all of a booking's still-confirmed tickets (FR-FE-08, FR-FE-23, ADR-027).
 * All of them by default; the server checks the count again under its lock.
 */
export function CancelDialog({
  booking,
  onClose,
  onCancelled,
  onFailed,
}: {
  booking: Booking;
  onClose: () => void;
  onCancelled: (booking: Booking, tickets: number) => void;
  onFailed: () => void;
}) {
  const countId = useId();
  const left = booking.confirmedTickets;
  const [typed, setTyped] = useState(String(left));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const count = validCount(typed, left);
  const all = count === left;

  async function confirm() {
    if (count === null) return;
    setSubmitting(true);
    setError(null);
    try {
      onCancelled(await cancelBooking(booking.id, count), count);
    } catch (failure) {
      setError(errorMessage(failure));
      setSubmitting(false);
      onFailed();
    }
  }

  return (
    <Modal title={all ? 'Cancel this booking?' : 'Cancel some tickets?'} onClose={onClose}>
      <p className="text-night-300">
        <strong className="text-night-100">{booking.event.name}</strong> ·{' '}
        {left === 1
          ? `1 ticket · ${formatMoney(booking.confirmedTotal)}`
          : count === null
            ? `${ticketsText(left)} confirmed`
            : `Cancel ${count} of ${ticketsText(left)} · ${formatMoney(estimateTotal(booking.unitPrice, count))}`}
      </p>
      {left > 1 && (
        <div className="mt-4">
          <FieldShell
            id={countId}
            label="Tickets to cancel"
            error={count === null ? `Choose from 1 to ${left} tickets.` : undefined}
            hint={`${formatMoney(booking.unitPrice)} per ticket, as booked · the rest stay yours`}
          >
            {(aria) => (
              <input
                id={countId}
                {...aria}
                type="number"
                inputMode="numeric"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                className={`${aria.className} w-28 text-center`}
              />
            )}
          </FieldShell>
        </div>
      )}
      <p className="mt-3 text-sm text-night-400">
        {all ? 'Your seats go' : 'Those seats go'} straight back on sale for someone else. This
        can't be undone.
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
          disabled={count === null}
          loading={submitting}
          loadingLabel="Cancelling…"
          onClick={() => void confirm()}
        >
          {all || count === null ? 'Yes, cancel' : `Yes, cancel ${ticketsText(count)}`}
        </Button>
      </div>
    </Modal>
  );
}
