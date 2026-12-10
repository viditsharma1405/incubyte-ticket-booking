/** The single source of "now" for business rules and token expiry (ADR-012). */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };
