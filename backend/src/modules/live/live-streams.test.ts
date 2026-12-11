import { describe, expect, it, vi } from 'vitest';
import { createLiveStreams } from './live-streams.js';

describe('createLiveStreams', () => {
  it('counts streams and frees a slot when released', () => {
    const streams = createLiveStreams({ max: 2, maxPerUser: 2 });

    const release = streams.acquire('u1', vi.fn());
    streams.acquire('u2', vi.fn());
    expect(streams.size).toBe(2);

    release();
    expect(streams.size).toBe(1);
  });

  it('ends every open stream on closeAll (graceful shutdown)', () => {
    const streams = createLiveStreams({ max: 5, maxPerUser: 5 });
    const ends = [vi.fn(), vi.fn()];
    ends.forEach((end, i) => streams.acquire(`u${i}`, end));

    streams.closeAll();

    ends.forEach((end) => expect(end).toHaveBeenCalledOnce());
    expect(streams.size).toBe(0);
  });
});
