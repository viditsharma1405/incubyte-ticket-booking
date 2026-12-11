import { afterEach, describe, expect, it, vi } from 'vitest';
import { canUseWebGL } from './webgl';

afterEach(() => vi.restoreAllMocks());

describe('canUseWebGL', () => {
  it('is true when the browser gives a WebGL context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    expect(canUseWebGL()).toBe(true);
  });

  it('is false when there is no WebGL context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(canUseWebGL()).toBe(false);
  });

  it('is false when asking for a context throws', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(canUseWebGL()).toBe(false);
  });
});
