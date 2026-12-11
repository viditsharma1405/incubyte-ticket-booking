/**
 * Server-generated event codes (ADR-020). The number comes from the PostgreSQL sequence
 * event_code_seq, so concurrent creates never get the same code; a rolled-back create leaves a gap.
 */
const RESERVED = /^EVT-\d+$/;

export const RESERVED_CODE_MESSAGE = 'EVT- followed by digits is reserved for generated codes';

/** EVT-000123: at least six digits, never truncated. */
export function formatGeneratedCode(n: bigint): string {
  return `EVT-${n.toString().padStart(6, '0')}`;
}

/** True for codes only the server may issue (expects a trimmed, uppercased code). */
export function isReservedCode(code: string): boolean {
  return RESERVED.test(code);
}
