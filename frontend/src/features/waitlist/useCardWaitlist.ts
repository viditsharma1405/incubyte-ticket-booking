import { useState } from 'react';
import { ApiError } from '../../api/client';
import type { WaitlistEntry } from '../../api/types';
import { joinWaitlist } from '../../api/waitlist';
import { errorMessage } from '../../lib/errors';

export type CardWaitlistState =
  | { status: 'idle' }
  | { status: 'joining' }
  | { status: 'joined'; entry: WaitlistEntry }
  | { status: 'already' }
  | { status: 'error'; message: string };

/**
 * Joining a sold-out event's waitlist straight from its card (FR-FE-20). When seats came back
 * in the meantime (SEATS_AVAILABLE), the caller reloads the list so Book returns.
 */
export function useCardWaitlist(eventId: string, onSeatsAvailable?: () => void) {
  const [state, setState] = useState<CardWaitlistState>({ status: 'idle' });

  async function join() {
    setState({ status: 'joining' });
    try {
      setState({ status: 'joined', entry: await joinWaitlist(eventId) });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ALREADY_ON_WAITLIST') {
        setState({ status: 'already' });
      } else if (error instanceof ApiError && error.code === 'SEATS_AVAILABLE') {
        setState({ status: 'idle' });
        onSeatsAvailable?.();
      } else {
        setState({ status: 'error', message: errorMessage(error) });
      }
    }
  }

  return { state, join };
}
