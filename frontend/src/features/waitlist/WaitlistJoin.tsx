import { useState } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/client';
import type { WaitlistEntry } from '../../api/types';
import { joinWaitlist } from '../../api/waitlist';
import { Button } from '../../components/ui/Button';
import { errorMessage } from '../../lib/errors';

type State =
  | { status: 'idle' }
  | { status: 'joining' }
  | { status: 'joined'; entry: WaitlistEntry }
  | { status: 'already' }
  | { status: 'error'; message: string };

const myWaitlistLink = (
  <Link to="/waitlist" className="font-semibold underline underline-offset-4">
    My Waitlist
  </Link>
);

/**
 * "Join the waitlist" on a sold-out event (FR-FE-20). Joining holds no ticket: it only puts
 * the account in line for an email when tickets come back (BR-23). Admins may join, but are
 * never notified (AMB-36), and the wording says so.
 */
export function WaitlistJoin({
  eventId,
  onSeatsAvailable,
}: {
  eventId: string;
  /** The event isn't sold out any more: the page reloads it so Book appears. */
  onSeatsAvailable: (message: string) => void;
}) {
  const [state, setState] = useState<State>({ status: 'idle' });

  async function join() {
    setState({ status: 'joining' });
    try {
      setState({ status: 'joined', entry: await joinWaitlist(eventId) });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ALREADY_ON_WAITLIST') {
        setState({ status: 'already' });
      } else if (error instanceof ApiError && error.code === 'SEATS_AVAILABLE') {
        onSeatsAvailable(error.message);
      } else {
        setState({ status: 'error', message: errorMessage(error) });
      }
    }
  }

  if (state.status === 'joined' || state.status === 'already') {
    return (
      <div
        role="status"
        aria-label="Waitlist"
        className="mt-4 rounded-xl bg-ink/[0.06] p-4 text-sm text-ink ring-1 ring-ink/10"
      >
        {state.status === 'already' ? (
          <p>You're already on the waitlist for this event. See {myWaitlistLink}.</p>
        ) : (
          <JoinedText entry={state.entry} />
        )}
      </div>
    );
  }

  return (
    <div className="mt-4">
      {state.status === 'error' && (
        <p role="alert" className="mb-3 text-sm font-semibold text-rose-700">
          {state.message}
        </p>
      )}
      <Button
        variant="secondary"
        size="lg"
        className="w-full"
        loading={state.status === 'joining'}
        loadingLabel="Joining…"
        onClick={() => void join()}
      >
        Join the waitlist
      </Button>
      <p className="mt-2 text-xs text-ink-soft">
        If tickets come back, the first customer in line gets an email. Nothing is held for you.
      </p>
    </div>
  );
}

function JoinedText({ entry }: { entry: WaitlistEntry }) {
  if (!entry.notificationEligible) {
    return (
      <p>
        <strong>You're on the waitlist</strong>, but you won't be notified: only customer accounts
        can book. See {myWaitlistLink}.
      </p>
    );
  }
  return (
    <>
      <p>
        <strong>You're on the waitlist</strong>
        {entry.position !== null && <> — #{entry.position} in line</>}.
      </p>
      <p className="mt-1">
        If tickets come back and it's your turn, we'll email you. Tickets are not held for you:
        they're sold first come, first served. See {myWaitlistLink}.
      </p>
    </>
  );
}
