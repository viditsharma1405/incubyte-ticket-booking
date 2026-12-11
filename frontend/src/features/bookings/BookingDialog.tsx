import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { createBooking } from '../../api/bookings';
import { ApiError } from '../../api/client';
import type { Booking, TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { buttonClasses } from '../../components/ui/button-styles';
import { TextField } from '../../components/ui/Field';
import { Modal } from '../../components/ui/Modal';
import { formatEventDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { estimateTotal, formatMoney } from '../../lib/money';
import { validateTicketQuantity } from '../events/eventRules';
import { venueLabel } from '../events/venue';

/**
 * Choose a quantity, book, then show the confirmation with the prices the server stored.
 * onBooked: seats were taken; onConflict: the server refused (409), so seat data is stale.
 */
export function BookingDialog({
  event,
  onClose,
  onBooked,
  onConflict,
}: {
  event: TicketEvent;
  onClose: () => void;
  onBooked: (booking: Booking) => void;
  onConflict: () => void;
}) {
  const [quantity, setQuantity] = useState('1');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<Booking | null>(null);
  const valid = validateTicketQuantity(quantity, event.seatsAvailable) === null;

  async function handleSubmit(formEvent: FormEvent) {
    formEvent.preventDefault();
    const problem = validateTicketQuantity(quantity, event.seatsAvailable);
    setFieldError(problem);
    if (problem) return;
    setSubmitting(true);
    setServerError(null);
    try {
      const created = await createBooking(event.id, Number(quantity));
      setBooking(created);
      onBooked(created);
    } catch (error) {
      setServerError(errorMessage(error));
      if (error instanceof ApiError && error.status === 409) onConflict();
    } finally {
      setSubmitting(false);
    }
  }

  if (booking) {
    return (
      <Modal title="Booking confirmed" onClose={onClose}>
        <p className="text-slate-600">
          You're going to <strong className="text-slate-900">{booking.event.name}</strong>.
        </p>
        <dl className="mt-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-slate-500">Tickets</dt>
            <dd className="font-semibold">
              {booking.tickets === 1 ? '1 ticket' : `${booking.tickets} tickets`}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Price</dt>
            <dd>{formatMoney(booking.unitPrice)} per ticket</dd>
          </div>
          <div className="flex justify-between border-t border-slate-200 pt-2">
            <dt className="font-semibold">Total paid</dt>
            <dd className="text-lg font-bold">{formatMoney(booking.totalPrice)}</dd>
          </div>
        </dl>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Link to="/bookings" className={buttonClasses('secondary')}>
            View my bookings
          </Link>
          <Button onClick={onClose}>Done</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Book tickets" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        <div>
          <p className="font-semibold text-slate-900">{event.name}</p>
          <p className="text-sm text-slate-600">
            {venueLabel(event)} · {formatEventDate(event.startsAt)}
          </p>
        </div>
        {serverError && <Alert>{serverError}</Alert>}
        <TextField
          label="Number of tickets"
          type="number"
          inputMode="numeric"
          min={1}
          max={event.seatsAvailable}
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
          error={fieldError ?? undefined}
          hint={`${formatMoney(event.ticketPrice)} per ticket · ${event.seatsAvailable} available`}
        />
        <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3">
          <span className="text-sm text-slate-600">Estimated total</span>
          <span className="text-lg font-bold">
            {valid ? formatMoney(estimateTotal(event.ticketPrice, Number(quantity))) : '—'}
          </span>
        </div>
        <div className="flex justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting} loadingLabel="Booking…">
            Confirm booking
          </Button>
        </div>
      </form>
    </Modal>
  );
}
