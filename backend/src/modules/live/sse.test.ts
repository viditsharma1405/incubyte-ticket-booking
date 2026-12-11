import { describe, expect, it } from 'vitest';
import { sseComment, sseFrame } from './sse.js';

describe('Server-Sent Events framing', () => {
  it('writes a named event with JSON data, ending with a blank line', () => {
    expect(sseFrame('seats', { id: 'e1', seatsAvailable: 3 })).toBe(
      'event: seats\ndata: {"id":"e1","seatsAvailable":3}\n\n',
    );
  });

  it('writes comments for heartbeats (ignored by EventSource)', () => {
    expect(sseComment('ping')).toBe(': ping\n\n');
  });
});
