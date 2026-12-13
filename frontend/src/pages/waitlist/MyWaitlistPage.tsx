import { useState } from 'react';
import type { WaitlistEntry } from '../../api/types';
import { getMyWaitlist, leaveWaitlist } from '../../api/waitlist';
import { useCurrentUser } from '../../auth/auth-context';
import { Alert } from '../../components/ui/Alert';
import { Button, ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { LoadingState } from '../../components/ui/Spinner';
import { useLiveWaitlist } from '../../features/live/live-context';
import { WaitlistItem } from '../../features/waitlist/WaitlistItem';
import { errorMessage } from '../../lib/errors';
import { useAsyncData } from '../../lib/useAsyncData';

type Notice = { tone: 'success' | 'error'; text: string };

/** Every waitlist the account joined, newest first (FR-FE-21). */
export function MyWaitlistPage() {
  const { state: loaded, reload, setData } = useAsyncData(getMyWaitlist, []);
  // While the live stream is up, its latest list replaces the loaded one (ADR-028).
  const live = useLiveWaitlist();
  const state = loaded.status === 'success' && live ? { ...loaded, data: [...live] } : loaded;
  const isAdmin = useCurrentUser().role === 'admin';
  const [leavingId, setLeavingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  async function leave(entry: WaitlistEntry) {
    setLeavingId(entry.id);
    setNotice(null);
    try {
      await leaveWaitlist(entry.id);
      setData((list) =>
        list.map((e) => (e.id === entry.id ? { ...e, status: 'left', position: null } : e)),
      );
      setNotice({ tone: 'success', text: `You've left the waitlist for ${entry.event.name}.` });
    } catch (error) {
      setNotice({ tone: 'error', text: errorMessage(error) });
      reload();
    } finally {
      setLeavingId(null);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="In line"
        title="My Waitlist"
        description="Sold-out events you're waiting on. When tickets come back, the first customer in line gets an email and a short head start. Nothing is held: tickets are sold first come, first served."
      />
      {isAdmin && (
        <div className="mb-6">
          <Alert tone="info">
            Admin accounts can't book, so you won't get emails from a waitlist. You can still join
            and leave to see how it works.
          </Alert>
        </div>
      )}
      {notice && (
        <div className="mb-6">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      )}
      {state.status === 'loading' && <LoadingState label="Loading your waitlist…" />}
      {state.status === 'error' && (
        <Alert
          title="Your waitlist didn't load."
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
          title="You're not on any waitlists"
          description="When an event sells out, join its waitlist from the event page and it shows up here."
          action={<ButtonLink to="/">Browse events</ButtonLink>}
        />
      )}
      {state.status === 'success' && state.data.length > 0 && (
        <div className="space-y-4">
          {state.data.map((entry) => (
            <WaitlistItem
              key={entry.id}
              entry={entry}
              now={new Date()}
              leaving={leavingId === entry.id}
              onLeave={(e) => void leave(e)}
            />
          ))}
        </div>
      )}
    </>
  );
}
