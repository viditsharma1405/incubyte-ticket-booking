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

  function handleCancelled(updated: Booking) {
    setData((list) => list.map((booking) => (booking.id === updated.id ? updated : booking)));
    setCancelling(null);
    setNotice(
      `Booking cancelled. ${updated.tickets === 1 ? 'The seat is' : 'The seats are'} back on sale.`,
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="Your tickets"
        title="My Bookings"
        description="Every booking you have made, with the price you paid."
      />
      {notice && (
        <div className="mb-6">
          <Alert tone="success">{notice}</Alert>
        </div>
      )}
      {state.status === 'loading' && <LoadingState label="Loading your bookings…" />}
      {state.status === 'error' && (
        <Alert
          title="We couldn't load your bookings."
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
          title="No bookings yet"
          description="When you book tickets they appear here."
          action={<ButtonLink to="/">Browse events</ButtonLink>}
        />
      )}
      {state.status === 'success' && state.data.length > 0 && (
        <div className="space-y-4">
          {state.data.map((booking) => (
            <BookingItem
              key={booking.id}
              booking={booking}
              now={new Date()}
              onCancel={setCancelling}
            />
          ))}
        </div>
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
