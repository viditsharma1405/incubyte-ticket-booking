import { describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from './client';

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(() =>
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
