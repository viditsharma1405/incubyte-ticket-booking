import { expect, request, test, type Page } from '@playwright/test';
import { APP_URL, apiAs, createEvents, logIn, registerUser, unique } from './support';

/**
 * A raw request from inside the page: same origin and cookies as the SPA. `csrf` is 'cookie'
 * (send the tb_csrf value, like the SPA), 'none' (no header) or a literal header value.
 */
function postFromPage(page: Page, path: string, body: unknown, csrf: string) {
  return page.evaluate(
    async ({ path, body, csrf }) => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const fromCookie = /(?:^|; )tb_csrf=([^;]*)/.exec(document.cookie)?.[1];
      if (csrf === 'cookie' && fromCookie) headers['X-CSRF-Token'] = decodeURIComponent(fromCookie);
      else if (csrf !== 'none' && csrf !== 'cookie') headers['X-CSRF-Token'] = csrf;
      const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
      const text = await response.text();
      return {
        status: response.status,
        body: text ? (JSON.parse(text) as { error?: { code: string } }) : null,
      };
    },
    { path, body, csrf },
  );
}

async function seatsOf(page: Page, eventId: string): Promise<number> {
  const response = await page.request.get(`/api/events/${eventId}`);
  return ((await response.json()) as { data: { seatsAvailable: number } }).data.seatsAvailable;
}

/**
 * Books one ticket through the UI. `tamper` runs after the SPA has loaded (loading calls
 * GET /api/auth/me, which re-issues a valid token) and before the booking is sent.
 */
async function bookInUi(page: Page, name: string, tamper?: () => Promise<void>) {
  await page.goto('/');
  await page
    .getByRole('article', { name })
    .getByRole('button', { name: `Book ${name}` })
    .click();
  await tamper?.();
  const dialog = page.getByRole('dialog', { name: 'Book tickets' });
  await dialog.getByRole('button', { name: 'Confirm booking' }).click();
  return dialog;
}

test.describe('CSRF protection in a real browser (ADR-014, ISS-03)', () => {
  let event: { id: string; name: string };

  test.beforeEach(async ({ page }) => {
    const [created] = await createEvents([{ name: `Csrf ${unique('n')}`, seatsAvailable: 10 }]);
    event = created!;
    const user = await registerUser('Farah');
    await logIn(page, user.email, user.password);
  });

  test('a valid token: the SPA and a raw request with the cookie value both book', async ({
    page,
  }) => {
    await bookInUi(page, event.name);
    await expect(page.getByRole('dialog', { name: 'Booking confirmed' })).toBeVisible();

    const raw = await postFromPage(page, `/api/events/${event.id}/book`, { tickets: 1 }, 'cookie');
    expect(raw.status).toBe(201);
    expect(await seatsOf(page, event.id)).toBe(8);
  });

  test('a missing token is rejected and nothing changes', async ({ page, context }) => {
    const raw = await postFromPage(page, `/api/events/${event.id}/book`, { tickets: 1 }, 'none');
    expect(raw).toEqual({
      status: 403,
      body: { error: expect.objectContaining({ code: 'CSRF_REJECTED' }) },
    });

    const dialog = await bookInUi(page, event.name, () =>
      context.clearCookies({ name: 'tb_csrf' }),
    );
    await expect(dialog.getByRole('alert')).toContainText('rejected by CSRF protection');
    expect(await seatsOf(page, event.id)).toBe(10);

    // Reloading calls GET /api/auth/me, which re-issues the token; booking works again.
    await page.reload();
    await bookInUi(page, event.name);
    await expect(page.getByRole('dialog', { name: 'Booking confirmed' })).toBeVisible();
    expect(await seatsOf(page, event.id)).toBe(9);
  });

  test("an invalid or another session's token is rejected and nothing changes", async ({
    page,
    context,
  }) => {
    const forged = await postFromPage(
      page,
      `/api/events/${event.id}/book`,
      { tickets: 1 },
      'forged.token',
    );
    expect(forged.status).toBe(403);
    expect(forged.body?.error?.code).toBe('CSRF_REJECTED');

    const other = await registerUser('Gita');
    const otherSession = await apiAs(other.email, other.password);
    const borrowed = await postFromPage(
      page,
      `/api/events/${event.id}/book`,
      { tickets: 1 },
      otherSession.csrf,
    );
    expect(borrowed.status).toBe(403);
    await otherSession.api.dispose();

    const dialog = await bookInUi(page, event.name, () =>
      context.addCookies([{ name: 'tb_csrf', value: 'forged.value', url: APP_URL }]),
    );
    await expect(dialog.getByRole('alert')).toContainText('rejected by CSRF protection');
    expect(await seatsOf(page, event.id)).toBe(10);
  });

  test('a request from another origin is rejected', async () => {
    const user = await registerUser('Hari');
    const evil = await request.newContext({
      baseURL: APP_URL,
      extraHTTPHeaders: { Origin: 'https://evil.example' },
    });
    const response = await evil.post('/api/auth/login', { data: user });
    expect(response.status()).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'CSRF_REJECTED',
    );
    await evil.dispose();
  });
});

test("a customer cannot cancel another customer's booking (ownership)", async ({ page }) => {
  const [event] = await createEvents([{ name: `Owned ${unique('n')}`, seatsAvailable: 10 }]);
  const owner = await registerUser('Isha');
  const ownerApi = await apiAs(owner.email, owner.password);
  const created = await ownerApi.send('post', `/api/events/${event!.id}/book`, { tickets: 2 });
  const bookingId = ((await created.json()) as { data: { id: string } }).data.id;

  const intruder = await registerUser('Jay');
  await logIn(page, intruder.email, intruder.password);
  const attempt = await postFromPage(page, `/api/bookings/${bookingId}/cancel`, {}, 'cookie');
  expect(attempt.status).toBe(403);
  expect(attempt.body?.error?.code).toBe('NOT_BOOKING_OWNER');

  await page.goto('/bookings');
  await expect(page.getByRole('heading', { name: 'No bookings yet' })).toBeVisible();

  const mine = await ownerApi.api.get('/api/bookings/me');
  const [booking] = ((await mine.json()) as { data: { status: string }[] }).data;
  expect(booking!.status).toBe('confirmed');
  expect(await seatsOf(page, event!.id)).toBe(8);
  await ownerApi.api.dispose();
});
