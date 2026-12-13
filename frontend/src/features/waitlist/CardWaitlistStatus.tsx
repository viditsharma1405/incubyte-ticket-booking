import { Link } from 'react-router';
import type { CardWaitlistState } from './useCardWaitlist';

const myWaitlist = (
  <Link to="/waitlist" className="font-semibold underline underline-offset-4">
    My Waitlist
  </Link>
);

/** The card's answer to "Join waitlist": joined (never a reservation, BR-23) or why not. */
export function CardWaitlistStatus({ state }: { state: CardWaitlistState }) {
  if (state.status === 'error') {
    return (
      <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">
        {state.message}
      </p>
    );
  }
  if (state.status !== 'joined' && state.status !== 'already') return null;
  let text;
  if (state.status === 'already') {
    text = <>Already on the waitlist. See {myWaitlist}.</>;
  } else if (!state.entry.notificationEligible) {
    text = <>On the waitlist — admins aren't notified. See {myWaitlist}.</>;
  } else {
    text = (
      <>
        On the waitlist{state.entry.position !== null && <> — #{state.entry.position} in line</>}.
        Not held: tickets stay on open sale, and we'll email you when it's your turn. See{' '}
        {myWaitlist}.
      </>
    );
  }
  return (
    <p
      role="status"
      aria-label="Waitlist"
      className="mt-3 rounded-xl bg-ink/[0.06] px-3 py-2 text-sm text-ink ring-1 ring-ink/10"
    >
      {text}
    </p>
  );
}
