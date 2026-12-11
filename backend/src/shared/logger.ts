/** Minimal logging port so tests can silence or inspect logs. */
export interface Logger {
  warn(message: string, error?: unknown): void;
  error(message: string, error?: unknown): void;
}

export const consoleLogger: Logger = {
  warn: (message, error) => console.warn(message, error),
  error: (message, error) => console.error(message, error),
};
