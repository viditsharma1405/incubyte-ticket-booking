import { expect, test } from '@playwright/test';
import { PASSWORD, apiAs, createEvents, logIn, registerUser, unique } from './support';

test('a customer registers, books, sees the booking and cancels it', async ({ page }) => {
  const [event] = await createEvents([
    { name: `Rock ${unique('n')}`, ticketPrice: '25.00', seatsAvailable: 5 },
  ]);

  await page.goto('/register');
  await page.getByLabel('Name').fill('Asha Rao');
  await page.getByLabel('Email').fill(`${unique('asha').toLowerCase()}@example.com`);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Upcoming events' })).toBeVisible();

  await page.getByLabel('Search events').fill(event!.name);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('article', { name: event!.name });
  await expect(card).toContainText('Only 5 seats left');

  await card.getByRole('button', { name: `Book ${event!.name}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Book tickets' });
  await dialog.getByLabel('Number of tickets').fill('2');
  await expect(dialog).toContainText('₹50.00');
  await dialog.getByRole('button', { name: 'Confirm booking' }).click();

  const confirmed = page.getByRole('dialog', { name: 'Booking confirmed' });
  await expect(confirmed).toContainText('2 tickets');
  await expect(confirmed).toContainText('₹25.00 per ticket');
  await expect(confirmed).toContainText('₹50.00');
  await confirmed.getByRole('link', { name: 'View my bookings' }).click();

  const booking = page.getByRole('article', { name: event!.name });
  await expect(booking).toContainText('Confirmed');
  await expect(booking).toContainText('2 tickets');
  await booking.getByRole('button', { name: 'Cancel booking' }).click();
  await page
    .getByRole('dialog', { name: 'Cancel this booking?' })
    .getByRole('button', { name: 'Yes, cancel' })
    .click();
  await expect(booking).toContainText('Cancelled');
  await expect(booking.getByRole('button', { name: 'Cancel booking' })).toHaveCount(0);

  await page.goto(`/events/${event!.id}`);
  await expect(page.getByText('Only 5 seats left')).toBeVisible();
});

test('sold-out events and impossible quantities cannot be booked', async ({ page }) => {
  const [soldOut, small] = await createEvents([
    { name: `Full ${unique('n')}`, seatsAvailable: 0 },
    { name: `Small ${unique('n')}`, seatsAvailable: 3 },
  ]);
  const user = await registerUser('Ben');
  await logIn(page, user.email, user.password);

  const soldOutCard = page.getByRole('article', { name: soldOut!.name });
  await expect(soldOutCard).toContainText('Sold out');
  await soldOutCard.getByRole('button', { name: `Join the waitlist for ${soldOut!.name}` }).click();
  await expect(soldOutCard.getByRole('status', { name: 'Waitlist' })).toContainText(
    'On the waitlist — #1 in line',
  );

  await page
    .getByRole('article', { name: small!.name })
    .getByRole('button', { name: /^Book/ })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Book tickets' });
  await dialog.getByLabel('Number of tickets').fill('4');
  await dialog.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(dialog.getByText('Only 3 seats are available.')).toBeVisible();
});

test('the session survives a reload and logging out protects the pages', async ({ page }) => {
  const user = await registerUser('Chen');
  await logIn(page, user.email, user.password);

  await page.goto('/bookings');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'My Bookings' })).toBeVisible();

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/bookings');
  await expect(page).toHaveURL(/\/login$/);
});

test('a customer cancels part of a booking and keeps the rest (ADR-027)', async ({ page }) => {
  const [event] = await createEvents([
    { name: `Partial ${unique('n')}`, seatsAvailable: 10, ticketPrice: '100.00' },
  ]);
  const user = await registerUser('Splitter');
  const userApi = await apiAs(user.email, user.password);
  expect(
    (await userApi.send('post', `/api/events/${event!.id}/book`, { tickets: 5 })).status(),
  ).toBe(201);

  await logIn(page, user.email, user.password);
  await page.goto('/bookings');
  const stub = page.getByRole('article', { name: event!.name });
  await stub.getByRole('button', { name: 'Cancel booking' }).click();
  const dialog = page.getByRole('dialog', { name: /cancel/i });
  await dialog.getByRole('spinbutton', { name: 'Tickets to cancel' }).fill('2');
  await expect(dialog).toContainText('Cancel 2 of 5 tickets');
  await dialog.getByRole('button', { name: 'Yes, cancel 2 tickets' }).click();

  await expect(page.getByText('2 tickets cancelled.')).toBeVisible();
  await expect(stub).toContainText('3 of 5 tickets confirmed · 2 cancelled');
  await expect(stub).toContainText('Confirmed');
  const seats = await userApi.api.get(`/api/events/${event!.id}`);
  expect(((await seats.json()) as { data: { seatsAvailable: number } }).data.seatsAvailable).toBe(
    7,
  );

  // The rest can still be cancelled later.
  await stub.getByRole('button', { name: 'Cancel booking' }).click();
  await page
    .getByRole('dialog', { name: /cancel/i })
    .getByRole('button', { name: 'Yes, cancel' })
    .click();
  await expect(stub).toContainText('Cancelled');
  await userApi.api.dispose();
});
