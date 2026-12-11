import { describe, expect, it } from 'vitest';
import { formatGeneratedCode, isReservedCode } from './events.codes.js';

describe('generated event codes (ADR-020)', () => {
  it.each([
    [1n, 'EVT-000001'],
    [123n, 'EVT-000123'],
    [999_999n, 'EVT-999999'],
    [1_234_567n, 'EVT-1234567'],
  ])('formats sequence number %s as %s', (n, code) => {
    expect(formatGeneratedCode(n)).toBe(code);
  });

  it.each(['EVT-1', 'EVT-000123', 'EVT-1234567'])('treats %s as reserved', (code) => {
    expect(isReservedCode(code)).toBe(true);
  });

  it.each(['EVT-', 'EVT-ROCK', 'EVT-12A', 'MY-EVT-1', 'ROCK-2027', 'EVT1'])(
    'does not reserve %s',
    (code) => {
      expect(isReservedCode(code)).toBe(false);
    },
  );
});
