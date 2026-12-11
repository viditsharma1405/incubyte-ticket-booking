import { AnimatePresence, motion } from 'motion/react';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { createBooking } from '../../api/bookings';
import { ApiError } from '../../api/client';
import type { Booking, TicketEvent } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button } from '../../components/ui/Button';
import { buttonClasses } from '../../components/ui/button-styles';
import { FieldShell } from '../../components/ui/Field';
import { Icon } from '../../components/ui/Icon';
import { Modal } from '../../components/ui/Modal';
import { formatEventDate } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { estimateTotal, formatMoney } from '../../lib/money';
import { validateTicketQuantity } from '../events/eventRules';
import { venueLabel } from '../events/venue';
import { useLiveSeats } from '../live/live-context';
import { withLiveSeats } from '../live/liveSeats';
import { PrintedTicket } from './PrintedTicket';

const stepButton =
  'grid h-12 w-12 shrink-0 place-items-center rounded-full bg-white/[0.06] text-night-100 ring-1 ring-white/15 ' +
  'transition hover:bg-white/[0.12] active:scale-90 disabled:cursor-not-allowed disabled:opacity-35 disabled:active:scale-100';

/**
 * Choose a quantity, book, then show the confirmation with the prices the server stored.
 * onBooked: seats were taken; onConflict: the server refused (409), so seat data is stale.
 */
export function BookingDialog({
  event: loaded,
  onClose,
  onBooked,
  onConflict,
}: {
  event: TicketEvent;
  onClose: () => void;
  onBooked: (booking: Booking) => void;
  onConflict: () => void;
}) {
  // The limit follows the live count while the dialog is open (ADR-022); the server decides.
  const event = withLiveSeats(loaded, useLiveSeats().seatsFor);
  const [quantity, setQuantity] = useState('1');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [booking, setBooking] = useState<Booking | null>(null);
  const valid = validateTicketQuantity(quantity, event.seatsAvailable) === null;
  const quantityId = useId();
  // The stepper works from the typed number when it is a whole number, else from 1.
  const typed = /^\d+$/.test(quantity.trim()) ? Number(quantity) : 1;
  const step = (delta: number) => {
    setQuantity(String(Math.min(Math.max(typed + delta, 1), event.seatsAvailable)));
    setFieldError(null);
  };
  const total = valid ? formatMoney(estimateTotal(event.ticketPrice, Number(quantity))) : '—';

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
      <Modal eyebrow="You're in" title="Booking confirmed" onClose={onClose}>
        <p className="mb-5 text-night-300">
          You're going to <strong className="text-night-100">{booking.event.name}</strong>.
        </p>
        <PrintedTicket booking={booking} />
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
    <Modal eyebrow="Lock it in" title="Book tickets" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
        <div className="rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/[0.08]">
          <p className="font-display text-2xl leading-none font-extrabold uppercase">
            {event.name}
          </p>
          <p className="mt-1.5 text-sm text-night-400">
            {venueLabel(event)} · {formatEventDate(event.startsAt)}
          </p>
        </div>
        {serverError && <Alert>{serverError}</Alert>}
        <FieldShell
          id={quantityId}
          label="Number of tickets"
          error={fieldError ?? undefined}
          hint={`${formatMoney(event.ticketPrice)} per ticket · ${event.seatsAvailable} available`}
        >
          {(aria) => (
            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Fewer tickets"
                className={stepButton}
                disabled={typed <= 1}
                onClick={() => step(-1)}
              >
                <Icon name="minus" className="h-5 w-5" />
              </button>
              <input
                id={quantityId}
                {...aria}
                type="number"
                inputMode="numeric"
                min={1}
                max={event.seatsAvailable}
                value={quantity}
                onChange={(e) => {
                  setQuantity(e.target.value);
                  setFieldError(null);
                }}
                className={`${aria.className} text-center font-display !text-3xl font-extrabold [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none`}
              />
              <button
                type="button"
                aria-label="More tickets"
                className={stepButton}
                disabled={typed >= event.seatsAvailable}
                onClick={() => step(1)}
              >
                <Icon name="plus" className="h-5 w-5" />
              </button>
            </div>
          )}
        </FieldShell>
        <div className="flex items-center justify-between rounded-2xl bg-spot-400/[0.08] px-5 py-4 ring-1 ring-spot-400/20">
          <span className="font-mono text-[11px] tracking-[0.2em] text-spot-300 uppercase">
            Estimated total
          </span>
          <span className="relative h-9 overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={total}
                initial={{ y: 22, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: -22, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                className="block font-display text-3xl leading-9 font-black"
              >
                {total}
              </motion.span>
            </AnimatePresence>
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
