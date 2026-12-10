/**
 * The single place where the SPA talks to the backend (architecture §8).
 * Requests are same-origin, so the browser attaches the HttpOnly session cookie itself;
 * the JWT is never visible to JavaScript (ADR-007). State-changing requests echo the
 * readable tb_csrf cookie in the X-CSRF-Token header (ADR-014).
 */

const CSRF_COOKIE = 'tb_csrf';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'DELETE']);

function readCookie(name: string): string | undefined {
  for (const part of document.cookie.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

type SessionListener = () => void;
const sessionListeners = new Set<SessionListener>();

/**
 * Subscribes to "the server no longer accepts our session" (401 UNAUTHENTICATED on any
 * request). The auth provider uses it to log the user out of the UI. Returns unsubscribe.
 */
export function onSessionExpired(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export interface ApiErrorDetail {
  field: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetail[] | undefined;

  constructor(status: number, code: string, message: string, details?: ApiErrorDetail[]) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
}

interface ErrorEnvelope {
  error: { code: string; message: string; details?: ApiErrorDetail[] };
}

function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const { error } = value;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const hasBody = options.body !== undefined;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (hasBody) headers['Content-Type'] = 'application/json';
  const csrfToken = UNSAFE_METHODS.has(method) ? readCookie(CSRF_COOKIE) : undefined;
  if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers,
    ...(hasBody ? { body: JSON.stringify(options.body) } : {}),
  };

  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Could not reach the server. Check your connection and try again.',
    );
  }

  if (response.status === 204) return undefined as T;

  const payload = await readJson(response);
  if (response.ok && typeof payload === 'object' && payload !== null && 'data' in payload) {
    return (payload as { data: T }).data;
  }
  if (isErrorEnvelope(payload)) {
    const { code, message, details } = payload.error;
    if (response.status === 401 && code === 'UNAUTHENTICATED') {
      sessionListeners.forEach((listener) => listener());
    }
    throw new ApiError(response.status, code, message, details);
  }
  throw new ApiError(
    response.status,
    'UNEXPECTED_RESPONSE',
    'The server returned an unexpected response.',
  );
}
