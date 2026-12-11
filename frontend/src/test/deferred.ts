/** A promise the test resolves itself, so an in-between state (e.g. loading) can be asserted. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
