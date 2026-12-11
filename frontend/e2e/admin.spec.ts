import { expect, test } from '@playwright/test';
import { admin, apiAs, daysFromNow, logIn, registerUser, unique } from './support';

const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

test('customers cannot reach the admin area, in the UI or through the API', async ({ page }) => {
  const user = await registerUser('Dev');
  await logIn(page, user.email, user.password);

  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Admin' }),
  ).toHaveCount(0);
  await page.goto('/admin/events/new');
  await expect(page.getByRole('heading', { name: 'Not authorised' })).toBeVisible();

  const { api, send } = await apiAs(user.email, user.password);
  const response = await send('post', '/api/events', {});
  expect(response.status()).toBe(403);
  expect(((await response.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  await api.dispose();
});

test('an admin cannot book, and creates, edits, adds seats to and deletes an event; bookings stay visible', async ({
  page,
  browser,
}) => {
  const name = `Summit ${unique('n')}`;
  await logIn(page, admin().email, admin().password);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Admin' }).click();
  await page.getByRole('link', { name: 'New event' }).first().click(); // header action

  // No code to type: the server assigns one (ADR-020).
  await expect(page.getByLabel('Code')).toHaveCount(0);
  await page.getByLabel('Name').fill(name);
  await page.getByRole('combobox', { name: 'Venue' }).fill('eden');
  await page.getByRole('option', { name: 'Eden Gardens, Kolkata' }).click();
  await page.getByLabel('Category').selectOption('conference');
  await page.getByLabel('Date and time').fill(localInput(daysFromNow(30)));
  await page.getByLabel('Ticket price').fill('40');
  await page.getByLabel('Seats available').fill('10');
  await page.getByRole('button', { name: 'Create event' }).click();
  const created = page.getByText(new RegExp(`^${name} was created with code EVT-\\d{6,}\\.$`));
  await expect(created).toBeVisible();
  const code = /EVT-\d+/.exec((await created.textContent())!)![0];

  const row = page.getByRole('row', { name: new RegExp(name) });
  const href = await row.getByRole('link', { name: 'Edit' }).getAttribute('href');
  const eventId = href!.split('/')[3]!;
  await row.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Code')).toHaveValue(code);
  await expect(page.getByLabel('Code')).toHaveAttribute('readonly', '');
  await page.getByLabel('Ticket price').fill('45');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(`${name} was updated.`)).toBeVisible();
  await expect(row).toContainText('₹45.00');

  // A customer books 2 tickets at the new price.
  // Admin accounts cannot book (AMB-18 revised): no My Bookings link, and the API refuses.
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'My Bookings' }),
  ).toHaveCount(0);
  const adminApi = await apiAs(admin().email, admin().password);
  const adminBooking = await adminApi.send('post', `/api/events/${eventId}/book`, { tickets: 1 });
  expect(adminBooking.status()).toBe(403);
  expect(((await adminBooking.json()) as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  await adminApi.api.dispose();

  const customer = await registerUser('Esha');
  const customerApi = await apiAs(customer.email, customer.password);
  const booked = await customerApi.send('post', `/api/events/${eventId}/book`, { tickets: 2 });
  expect(booked.status()).toBe(201);
  await customerApi.api.dispose();

  await page.reload();
  await row.getByRole('button', { name: 'Add seats' }).click();
  const seats = page.getByRole('dialog', { name: `Add seats to ${name}` });
  await seats.getByLabel('Seats to add').fill('5');
  await seats.getByRole('button', { name: 'Add seats' }).click();
  await expect(row.getByRole('cell', { name: '13', exact: true })).toBeVisible(); // 10 - 2 + 5

  await row.getByRole('button', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: `Delete ${name}?` })
    .getByRole('button', { name: 'Delete event' })
    .click();
  await expect(page.getByText(`${name} was deleted.`)).toBeVisible();
  await expect(row).toHaveCount(0);

  const customerContext = await browser.newContext();
  const customerPage = await customerContext.newPage();
  await logIn(customerPage, customer.email, customer.password);
  await customerPage.goto('/bookings');
  const booking = customerPage.getByRole('article', { name });
  await expect(booking).toContainText('Event removed');
  await expect(booking).toContainText('₹45.00 per ticket');
  await booking.getByRole('button', { name: 'Cancel booking' }).click();
  await customerPage
    .getByRole('dialog', { name: 'Cancel this booking?' })
    .getByRole('button', { name: 'Yes, cancel' })
    .click();
  await expect(booking).toContainText('Cancelled');
  await customerContext.close();
});
