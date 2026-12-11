import { act } from '@testing-library/react';

type Listener = (event: MessageEvent<string>) => void;

/**
 * A stand-in for the browser's EventSource (jsdom has none). Install it with
 * vi.stubGlobal('EventSource', FakeEventSource); drive it with open(), emit() and fail().
 */
export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  static latest(): FakeEventSource {
    const source = FakeEventSource.instances.at(-1);
    if (!source) throw new Error('no EventSource was created');
    return source;
  }

  static reset() {
    FakeEventSource.instances = [];
  }

  readyState = FakeEventSource.CONNECTING;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly listeners = new Map<string, Listener[]>();

  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close() {
    this.readyState = FakeEventSource.CLOSED;
  }

  open() {
    act(() => {
      this.readyState = FakeEventSource.OPEN;
      this.onopen?.();
    });
  }

  /** Delivers a named event; data is JSON-encoded unless it is already a string. */
  emit(type: string, data: unknown) {
    const message = { data: typeof data === 'string' ? data : JSON.stringify(data) };
    act(() => {
      (this.listeners.get(type) ?? []).forEach((listener) =>
        listener(message as MessageEvent<string>),
      );
    });
  }

  /** A dropped connection: the browser retries (CONNECTING) or gives up (CLOSED). */
  fail(state: 'retrying' | 'closed' = 'retrying') {
    act(() => {
      this.readyState = state === 'closed' ? FakeEventSource.CLOSED : FakeEventSource.CONNECTING;
      this.onerror?.();
    });
  }
}
