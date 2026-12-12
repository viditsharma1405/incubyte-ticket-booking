import { describe, expect, it } from 'vitest';
import { percentage } from './analytics.service.js';

describe('percentage', () => {
  it('is null when the denominator is 0 (AMB-42)', () => {
    expect(percentage(0, 0)).toBeNull();
  });

  it('rounds half up to one decimal', () => {
    expect(percentage(1, 3)).toBe(33.3);
    expect(percentage(2, 3)).toBe(66.7);
    expect(percentage(2, 7)).toBe(28.6);
    expect(percentage(1, 16)).toBe(6.3); // 6.25
    expect(percentage(1, 8)).toBe(12.5);
    expect(percentage(5, 5)).toBe(100);
    expect(percentage(0, 9)).toBe(0);
  });
});
