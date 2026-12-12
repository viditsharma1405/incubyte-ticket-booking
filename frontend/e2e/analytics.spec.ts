import { expect, test } from '@playwright/test';
import { admin, apiAs, createEvents, logIn, registerUser, unique } from './support';

/*
 * Admin analytics end to end (FR-AN-01...07, FR-FE-22): real browser, API and PostgreSQL.
 * Other specs share the database, so exact figures are asserted with an event filter.
 */
const indiaToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

test('an admin opens analytics, filters by event and dates, switches the trend and sees an empty range', async ({
  page,
}) => {
  const [alpha, beta] = await createEvents([
    { name: `Analytics Alpha ${unique('a')}`, ticketPrice: '40.00' },
    { name: `Analytics Beta ${unique('b')}`, ticketPrice: '15.00' },
  ]);
  const buyer = await registerUser('Buyer');
  const buyerApi = await apiAs(buyer.email, buyer.password);
  expect(
    (await buyerApi.send('post', `/api/events/${alpha!.id}/book`, { tickets: 3 })).status(),
  ).toBe(201);
  expect(
    (await buyerApi.send('post', `/api/events/${beta!.id}/book`, { tickets: 1 })).status(),
  ).toBe(201);
  await buyerApi.api.dispose();

  await logIn(page, admin().email, admin().password);
  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
  await expect(page.getByText(/India time, both days included/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Event performance' })).toBeVisible();

  // Event filter: only Alpha's bookings (made today, so inside the default 30 days).
  await page.getByLabel('Event', { exact: true }).selectOption({ label: alpha!.name });
  const bookings = page.getByRole('group', { name: 'Bookings made' });
  await expect(bookings.getByText('1', { exact: true })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Tickets booked' })).toContainText('3');
  await expect(page.getByRole('group', { name: 'Gross booking value' })).toContainText('120.00');
  const table = page.getByRole('table', { name: 'Event performance' });
  await expect(table.getByRole('row')).toHaveCount(2); // header + Alpha
  await expect(table).toContainText(alpha!.name);
  await expect(table).not.toContainText(beta!.name);
  await expect(page).toHaveURL(new RegExp(`eventId=${alpha!.id}`));

  // Trend granularity.
  const trend = page.getByRole('region', { name: 'Bookings and cancellations over time' });
  await expect(trend.getByRole('img', { name: /per day/ })).toBeVisible();
  for (const [label, unit] of [
    ['Weekly', 'week'],
    ['Monthly', 'month'],
    ['Daily', 'day'],
  ] as const) {
    await trend.getByText(label, { exact: true }).click();
    await expect(trend.getByRole('img', { name: new RegExp(`per ${unit}`) })).toBeVisible();
  }

  // Today only, still Alpha: the same booking.
  const today = indiaToday();
  await page.getByLabel('From', { exact: true }).fill(today);
  await page.getByLabel('To', { exact: true }).fill(today);
  await page.getByRole('button', { name: 'Apply dates' }).click();
  await expect(page).toHaveURL(new RegExp(`from=${today}&to=${today}`));
  await expect(page.getByRole('group', { name: 'Tickets booked' })).toContainText('3');

  // A range with nothing in it: one empty state, filters still there.
  await page.getByLabel('Event', { exact: true }).selectOption({ label: 'All events' });
  await page.getByLabel('From', { exact: true }).fill('2020-01-01');
  await page.getByLabel('To', { exact: true }).fill('2020-01-31');
  await page.getByRole('button', { name: 'Apply dates' }).click();
  await expect(page.getByRole('heading', { name: 'No activity in this range' })).toBeVisible();
  await expect(page.getByText('1 Jan 2020 – 31 Jan 2020')).toBeVisible();
  await expect(page.getByLabel('From', { exact: true })).toBeVisible();
});

test('a customer has no analytics link, page or API', async ({ page }) => {
  const customer = await registerUser('Curious');
  await logIn(page, customer.email, customer.password);
  await expect(page.getByRole('navigation', { name: 'Main' })).not.toContainText('Analytics');

  await page.goto('/analytics');
  await expect(page.getByRole('heading', { name: 'Not authorised' })).toBeVisible();

  const { api } = await apiAs(customer.email, customer.password);
  for (const endpoint of ['overview', 'events', 'trends', 'waitlist']) {
    expect((await api.get(`/api/admin/analytics/${endpoint}`)).status()).toBe(403);
  }
  await api.dispose();
});
