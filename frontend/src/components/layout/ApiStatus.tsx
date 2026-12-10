import { useEffect, useState } from 'react';
import { getHealth } from '../../api/health';

type Status = 'checking' | 'online' | 'offline';

const labels: Record<Status, string> = {
  checking: 'Checking API…',
  online: 'API online',
  offline: 'API unavailable',
};

const dotColours: Record<Status, string> = {
  checking: 'bg-slate-400',
  online: 'bg-emerald-500',
  offline: 'bg-rose-500',
};

/** Small indicator that the frontend can reach the backend through the /api proxy. */
export function ApiStatus() {
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    let active = true;
    getHealth()
      .then(() => active && setStatus('online'))
      .catch(() => active && setStatus('offline'));
    return () => {
      active = false;
    };
  }, []);

  return (
    <p className="flex items-center gap-2 text-sm text-slate-500" aria-live="polite">
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dotColours[status]}`} />
      {labels[status]}
    </p>
  );
}
