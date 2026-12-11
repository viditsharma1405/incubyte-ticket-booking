import { expect, test } from '@playwright/test';
import { admin, apiAs, createEvents, daysFromNow, logIn, unique } from './support';

const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

test('booked venues are greyed out, a new venue is saved for reuse, and the server enforces the date', async ({
  page,
}) => {
  const when = daysFromNow(40);
  await createEvents([
    { name: 'Stadium Gala', venue: 'Narendra Modi Stadium', city: 'Ahmedabad', startsAt: when },
  ]);
  await logIn(page, admin().email, admin().password);

  // A listed venue that already has an event that day cannot be picked.
  await page.goto('/admin/events/new');
  await page.getByLabel('Date and time').fill(localInput(when));
  const venue = page.getByRole('combobox', { name: 'Venue' });
  await venue.fill('narendra');
  const booked = page.getByRole('option', { name: /Narendra Modi Stadium, Ahmedabad/ });
  await expect(booked).toHaveAttribute('aria-disabled', 'true');
  await expect(booked).toContainText('Booked on this date');
  // Playwright itself refuses to click a disabled option; force it to show nothing is chosen.
  await booked.click({ force: true });
  await venue.press('Escape');
  await expect(venue).toHaveValue('');

  // "Other" adds a venue, which is then listed and booked on that day too.
  const lawn = `Lakeside Lawn ${unique('l')}`;
  const name = `Garden Concert ${unique('n')}`;
  await venue.click(); // reopen the list
  await page.getByRole('option', { name: 'Other – Add a new venue' }).click();
  await page.getByLabel('Venue name').fill(lawn);
  await page.getByLabel('City').fill('Udaipur');
  await page.getByLabel('Code').fill(unique('GC'));
  await page.getByLabel('Name', { exact: true }).fill(name);
  await page.getByLabel('Category').selectOption('concert');
  await page.getByLabel('Ticket price').fill('20');
  await page.getByLabel('Seats available').fill('50');
  await page.getByRole('button', { name: 'Create event' }).click();
  await expect(page.getByText(`${name} was created.`)).toBeVisible();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText(`${lawn}, Udaipur`);

  await page.goto('/admin/events/new');
  await page.getByLabel('Date and time').fill(localInput(when));
  await page.getByRole('combobox', { name: 'Venue' }).fill('lakeside');
  await expect(page.getByRole('option', { name: new RegExp(`${lawn}, Udaipur`) })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  // The API refuses the same venue and date even without the form (ADR-019).
  const { api, send } = await apiAs(admin().email, admin().password);
  const response = await send('post', '/api/events', {
    code: unique('GC'),
    name: 'Second Concert',
    newVenue: { name: lawn.toUpperCase(), city: 'udaipur' },
    category: 'concert',
    startsAt: when.toISOString(),
    ticketPrice: '5',
    seatsAvailable: 5,
  });
  expect(response.status()).toBe(409);
  expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
    'VENUE_UNAVAILABLE',
  );
  await api.dispose();
});
