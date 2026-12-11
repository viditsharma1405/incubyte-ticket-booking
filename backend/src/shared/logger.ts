/** Context attached to a log entry; requestId comes from the X-Request-Id middleware. */
export interface LogContext {
  requestId?: string;
}

/** Minimal logging port so tests can silence or inspect logs. */
export interface Logger {
  info(message: string, context?: LogContext): void;
  warn(message: string, error?: unknown, context?: LogContext): void;
  error(message: string, error?: unknown, context?: LogContext): void;
}

function describeError(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error) };
  const code = (error as { code?: unknown }).code;
  return {
    name: error.name,
    ...(typeof code === 'string' ? { code } : {}),
    message: error.message,
    stack: error.stack,
  };
}

/**
 * Structured logs: one JSON object per line (JSON.stringify escapes newlines, so a message
 * cannot forge extra entries). Only what is passed is logged: never bodies, cookies or headers.
 */
export function createJsonLogger(
  write: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  now: () => Date = () => new Date(),
): Logger {
  const log = (level: string, message: string, error: unknown, context: LogContext = {}) => {
    write(
      JSON.stringify({
        time: now().toISOString(),
        level,
        message,
        ...context,
        ...(error === undefined ? {} : { error: describeError(error) }),
      }),
    );
  };
  return {
    info: (message, context) => log('info', message, undefined, context),
    warn: (message, error, context) => log('warn', message, error, context),
    error: (message, error, context) => log('error', message, error, context),
  };
}
