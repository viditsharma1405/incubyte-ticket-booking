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
