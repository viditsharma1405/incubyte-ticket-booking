/** Minimal logging port so tests can silence or inspect logs. */
export interface Logger {
  error(message: string, error?: unknown): void;
}

export const consoleLogger: Logger = {
  error: (message, error) => console.error(message, error),
};
