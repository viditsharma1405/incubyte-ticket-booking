import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Express } from 'express';

export interface SseFrame {
  event: string;
  data: unknown;
}

/** Starts the app on a random local port; SSE needs a real socket (supertest buffers bodies). */
export async function listen(
  app: Express,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server: Server = await new Promise((resolve) => {
    const started = app.listen(0, '127.0.0.1', () => resolve(started));
  });
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/**
 * Opens GET /api/live/seats like a browser's EventSource would and parses the frames.
 * `next` waits for the next frame matching the predicate; `ended` resolves when the server
 * closes the stream.
 */
export async function openSeatStream(baseUrl: string, cookie?: string) {
  const abort = new AbortController();
  const res = await fetch(`${baseUrl}/api/live/seats`, {
    headers: { Accept: 'text/event-stream', ...(cookie ? { Cookie: cookie } : {}) },
    signal: abort.signal,
  });
  const frames: SseFrame[] = [];
  const waiters: { match: (f: SseFrame) => boolean; resolve: (f: SseFrame) => void }[] = [];
  let ended = false;
  let endResolve: () => void = () => undefined;
  const endedPromise = new Promise<void>((resolve) => (endResolve = resolve));

  const deliver = (frame: SseFrame) => {
    const waiter = waiters.find((w) => w.match(frame));
    if (waiter) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(frame);
    } else {
      frames.push(frame);
    }
  };

  if (res.ok && res.body) {
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    void (async () => {
      let buffer = '';
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let cut;
          while ((cut = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            let event = 'message';
            const data: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event: ')) event = line.slice(7);
              else if (line.startsWith('data: ')) data.push(line.slice(6));
            }
            if (data.length > 0) deliver({ event, data: JSON.parse(data.join('\n')) });
          }
        }
      } catch {
        // aborted by the test
      } finally {
        ended = true;
        endResolve();
      }
    })();
  }

  return {
    res,
    get ended() {
      return ended;
    },
    whenEnded: endedPromise,
    next(match: (frame: SseFrame) => boolean = () => true, timeoutMs = 3_000): Promise<SseFrame> {
      const queued = frames.find(match);
      if (queued) {
        frames.splice(frames.indexOf(queued), 1);
        return Promise.resolve(queued);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('no matching SSE frame in time')),
          timeoutMs,
        );
        waiters.push({
          match,
          resolve: (frame) => {
            clearTimeout(timer);
            resolve(frame);
          },
        });
      });
    },
    close: () => abort.abort(),
  };
}

export const seatsFor = (id: string) => (frame: SseFrame) =>
  frame.event === 'seats' && (frame.data as { id: string }).id === id;
