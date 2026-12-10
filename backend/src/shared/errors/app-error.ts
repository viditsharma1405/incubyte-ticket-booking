export interface ErrorDetail {
  field: string;
  message: string;
}

/**
 * An expected error that maps directly to an HTTP response
 * (`{ error: { code, message, details? } }`, see docs/api-design.md §1.2).
 * Domain-specific subclasses are added by later phases as they are needed.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** CSRF layers 2 and 3 (ADR-014) answer identically, so a client cannot tell which one failed. */
export function csrfRejected(): AppError {
  return new AppError(403, 'CSRF_REJECTED', 'The request was rejected by CSRF protection.');
}
