import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest, onSessionExpired } from './client';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
    response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function captureError(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('Expected the request to fail');
}

describe('apiRequest', () => {
  it('returns the data of a successful response', async () => {
    stubFetch(jsonResponse(200, { data: { status: 'ok' } }));

    await expect(apiRequest('/api/health')).resolves.toEqual({ status: 'ok' });
  });

  it('sends same-origin JSON requests with a serialised body', async () => {
    const fetchMock = stubFetch(jsonResponse(201, { data: { id: '1' } }));

    await apiRequest('/api/events/1/book', { method: 'POST', body: { tickets: 2 } });

    expect(fetchMock).toHaveBeenCalledWith('/api/events/1/book', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ tickets: 2 }),
    });
  });

  it('sends GET requests without a body or content type', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { data: [] }));

    await apiRequest('/api/events');

    expect(fetchMock).toHaveBeenCalledWith('/api/events', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
  });

  it('returns undefined for 204 No Content', async () => {
    stubFetch(new Response(null, { status: 204 }));

    await expect(apiRequest('/api/events/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('throws an ApiError carrying the server error envelope', async () => {
    const details = [{ field: 'tickets', message: 'Must be at most 3' }];
    stubFetch(
      jsonResponse(409, {
        error: { code: 'INSUFFICIENT_SEATS', message: 'Only 3 seats are available.', details },
      }),
    );

    const error = await captureError(apiRequest('/api/events/1/book', { method: 'POST' }));

    expect(error).toMatchObject({
      status: 409,
      code: 'INSUFFICIENT_SEATS',
      message: 'Only 3 seats are available.',
      details,
    });
  });

  it('throws UNEXPECTED_RESPONSE when an error response is not the API envelope', async () => {
    stubFetch(new Response('<html>Bad Gateway</html>', { status: 502 }));

    const error = await captureError(apiRequest('/api/health'));

    expect(error).toMatchObject({ status: 502, code: 'UNEXPECTED_RESPONSE' });
  });

  it('throws NETWORK_ERROR when the server cannot be reached', async () => {
    stubFetch(new TypeError('Failed to fetch'));

    const error = await captureError(apiRequest('/api/health'));

    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });
});

function setCsrfCookie(value: string | null) {
  document.cookie =
    value === null
      ? 'tb_csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT'
      : `tb_csrf=${value}; path=/`;
}

describe('CSRF token (ADR-014, ISS-03)', () => {
  afterEach(() => setCsrfCookie(null));

  it.each(['POST', 'PUT', 'DELETE'] as const)(
    'sends the tb_csrf cookie value as X-CSRF-Token on %s',
    async (method) => {
      setCsrfCookie('r4nd0m.s1gnature');
      const fetchMock = stubFetch(jsonResponse(200, { data: {} }));

      await apiRequest('/api/events/1', { method, body: { name: 'x' } });

      expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
        headers: { 'X-CSRF-Token': 'r4nd0m.s1gnature' },
      });
    },
  );

  it('decodes an URL-encoded cookie value', async () => {
    setCsrfCookie(encodeURIComponent('a+b/c='));
    const fetchMock = stubFetch(jsonResponse(200, { data: {} }));

    await apiRequest('/api/auth/logout', { method: 'POST' });

    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ headers: { 'X-CSRF-Token': 'a+b/c=' } });
  });

  it('never sends the token on GET requests', async () => {
    setCsrfCookie('r4nd0m.s1gnature');
    const fetchMock = stubFetch(jsonResponse(200, { data: [] }));

    await apiRequest('/api/events');

    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('X-CSRF-Token');
  });

  it('sends no header without the cookie, and reports the server rejection', async () => {
    const fetchMock = stubFetch(
      jsonResponse(403, {
        error: { code: 'CSRF_REJECTED', message: 'The request could not be verified.' },
      }),
    );

    const error = await captureError(apiRequest('/api/bookings/1/cancel', { method: 'POST' }));

    expect(fetchMock.mock.calls[0]?.[1]?.headers).not.toHaveProperty('X-CSRF-Token');
    expect(error).toMatchObject({ status: 403, code: 'CSRF_REJECTED' });
  });

  it('reports an invalid token rejected by the server', async () => {
    setCsrfCookie('tampered');
    stubFetch(
      jsonResponse(403, {
        error: { code: 'CSRF_REJECTED', message: 'The request could not be verified.' },
      }),
    );

    const error = await captureError(apiRequest('/api/events/1/book', { method: 'POST' }));

    expect(error).toMatchObject({ status: 403, code: 'CSRF_REJECTED' });
  });
});

describe('session expiry', () => {
  it('notifies listeners when the server says the session is missing or expired', async () => {
    const listener = vi.fn();
    const unsubscribe = onSessionExpired(listener);
    stubFetch(jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Log in.' } }));

    await captureError(apiRequest('/api/bookings/me'));
    unsubscribe();

    expect(listener).toHaveBeenCalledOnce();
  });

  it('does not treat wrong login credentials as an expired session', async () => {
    const listener = vi.fn();
    const unsubscribe = onSessionExpired(listener);
    stubFetch(
      jsonResponse(401, {
        error: { code: 'INVALID_CREDENTIALS', message: 'Wrong email or password.' },
      }),
    );

    await captureError(apiRequest('/api/auth/login', { method: 'POST', body: {} }));
    unsubscribe();

    expect(listener).not.toHaveBeenCalled();
  });

  it('stops notifying after unsubscribe', async () => {
    const listener = vi.fn();
    onSessionExpired(listener)();
    stubFetch(jsonResponse(401, { error: { code: 'UNAUTHENTICATED', message: 'Log in.' } }));

    await captureError(apiRequest('/api/bookings/me'));

    expect(listener).not.toHaveBeenCalled();
  });
});
