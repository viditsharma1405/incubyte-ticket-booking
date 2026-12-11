/** A short reference printed on the ticket: the first 8 id characters, without hyphens. */
export function bookingReference(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

/**
 * Bar widths (1-3) for the decorative barcode on a ticket, derived from the booking id so the
 * same booking always prints the same pattern. Not a scannable code.
 */
export function barcodeBars(seed: string, count = 32): number[] {
  // FNV-1a hash of the seed, then a xorshift sequence.
  let state = 2166136261;
  for (const char of seed) {
    state ^= char.charCodeAt(0);
    state = Math.imul(state, 16777619) >>> 0;
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    bars.push((state % 3) + 1);
  }
  return bars;
}
