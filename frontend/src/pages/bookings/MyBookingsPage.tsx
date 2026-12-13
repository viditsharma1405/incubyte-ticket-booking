import { motion } from 'motion/react';
import { useState } from 'react';
import { getMyBookings } from '../../api/bookings';
import type { Booking } from '../../api/types';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import { BookingItem } from '../../features/bookings/BookingItem';
import { CancelDialog } from '../../features/bookings/CancelDialog';
import { errorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';

export function MyBookingsPage() {
  const { state, reload, setData } = useAsyncData(getMyBookings, []);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function handleCancelled(updated: Booking, tickets: number) {
    setData((list) => list.map((booking) => (booking.id === updated.id ? updated : booking)));
    setCancelling(null);
    setNotice(
      updated.status === 'cancelled'
        ? `Booking cancelled. ${tickets === 1 ? 'Your seat is' : 'Your seats are'} back on sale for someone else.`
        : `${tickets === 1 ? '1 ticket' : `${tickets} tickets`} cancelled. ${tickets === 1 ? 'That seat is' : 'Those seats are'} back on sale for someone else.`,
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Your stubs"
        title="My Bookings"
        description="Every plan you've locked in, at the price you paid. Can't make it? Cancel before doors open and your seats go back on sale."
        actions={
          state.status === 'success' && state.data.length > 0 ? (
            <p className="font-mono text-xs tracking-[0.2em] text-night-400 uppercase">
              {state.data.filter((b) => b.status === 'confirmed').length} active ·{' '}
              {state.data.reduce(
                (sum, b) => sum + (b.status === 'confirmed' ? b.confirmedTickets : 0),
                0,
              )}{' '}
              seats held
            </p>
          ) : undefined
        }
      />
      {notice && (
        <div className="mb-6">
          <Alert tone="success">{notice}</Alert>
        </div>
      )}
      {state.status === 'loading' && <LoadingState label="Loading your bookings…" />}
      {state.status === 'error' && (
        <Alert
          title="Your stubs didn't load."
          action={
            <Button variant="secondary" size="sm" onClick={reload}>
              Try again
            </Button>
          }
        >
          {errorMessage(state.error)}
        </Alert>
      )}
      {state.status === 'success' && state.data.length === 0 && (
        <EmptyState
          title="No plans yet"
          description="Your weekend called. It wants a story. Book something and it shows up here."
          action={<ButtonLink to="/">Find something to do</ButtonLink>}
        />
      )}
      {state.status === 'success' && state.data.length > 0 && (
        <motion.div
          initial="hidden"
          animate="show"
          variants={{ show: { transition: { staggerChildren: 0.06 } } }}
          className="space-y-5"
        >
          {state.data.map((booking) => (
            <BookingItem
              key={booking.id}
              booking={booking}
              now={new Date()}
              onCancel={setCancelling}
            />
          ))}
        </motion.div>
      )}
      {cancelling && (
        <CancelDialog
          booking={cancelling}
          onClose={() => setCancelling(null)}
          onCancelled={handleCancelled}
          onFailed={reload}
        />
      )}
    </>
  );
}
