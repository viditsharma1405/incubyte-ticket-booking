import { useCallback, useEffect, useState } from 'react';

export type AsyncData<T> =
  { status: 'loading' } | { status: 'error'; error: unknown } | { status: 'success'; data: T };

type Key = string | number | boolean | null | undefined;
type Outcome<T> = { key: string } & (
  { status: 'error'; error: unknown } | { status: 'success'; data: T }
);

/**
 * Loads data on mount and whenever `keys` change. The state is "loading" until an answer for
 * the current keys arrives, so an answer to an older request is never shown. `reload()` runs
 * the request again; `setData` updates the loaded data locally (e.g. after a booking).
 */
export function useAsyncData<T>(load: () => Promise<T>, keys: readonly Key[]) {
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<Outcome<T> | null>(null);
  const requestKey = JSON.stringify([...keys, attempt]);

  useEffect(() => {
    let active = true;
    load()
      .then((data) => active && setOutcome({ key: requestKey, status: 'success', data }))
      .catch((error: unknown) => active && setOutcome({ key: requestKey, status: 'error', error }));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- requestKey captures load's inputs
  }, [requestKey]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);
  const setData = useCallback((update: (data: T) => T) => {
    setOutcome((current) =>
      current?.status === 'success' ? { ...current, data: update(current.data) } : current,
    );
  }, []);

  let state: AsyncData<T> = { status: 'loading' };
  if (outcome?.key === requestKey) {
    state =
      outcome.status === 'success'
        ? { status: 'success', data: outcome.data }
        : { status: 'error', error: outcome.error };
  }
  return { state, reload, setData };
}
