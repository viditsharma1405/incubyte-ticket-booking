import { describe, expect, it } from 'vitest';
import { ticks } from './axis';

describe('ticks', () => {
  it('gives an empty chart a 0-1 axis', () => {
    expect(ticks(0)).toEqual([0, 1]);
  });

  it('uses whole, clean steps that cover the maximum', () => {
    expect(ticks(1)).toEqual([0, 1]);
    expect(ticks(3)).toEqual([0, 1, 2, 3]);
    expect(ticks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(ticks(40)).toEqual([0, 10, 20, 30, 40]);
    expect(ticks(1234)).toEqual([0, 500, 1000, 1500]);
  });
});
