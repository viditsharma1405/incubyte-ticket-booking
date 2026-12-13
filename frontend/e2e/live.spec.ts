import { expect, test } from '@playwright/test';
import { admin, apiAs, createEvents, logIn, registerUser, unique } from './support';

/*
 * Live seat counts (ADR-022), end to end: real browser, real API, real PostgreSQL trigger.
 * One customer watches; someone else books, sells out and the admin removes the event.
 * The watcher's page is never reloaded.
 */
test('seat counts change live in another customer’s browser, with no reload', async ({
  browser,
}) => {
  const [event] = await createEvents([{ name: `Live ${unique('n')}`, seatsAvailable: 5 }]);
  const watcher = await registerUser('Watcher');
  const buyer = await registerUser('Buyer');

  const context = await browser.newContext();
  const page = await context.newPage();
  const streamOpened = page.waitForResponse(
    (response) => response.url().endsWith('/api/live/seats') && response.ok(),
  );
  await logIn(page, watcher.email, watcher.password);
  await page.getByLabel('Search events').fill(event!.name);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const card = page.getByRole('article', { name: event!.name });
  await expect(card).toContainText('Only 5 seats left');
  await streamOpened;
  await expect(page.getByText('Live', { exact: true })).toHaveCount(0);

  const someoneElse = await apiAs(buyer.email, buyer.password);
  const booked = await someoneElse.send('post', `/api/events/${event!.id}/book`, { tickets: 2 });
  expect(booked.status()).toBe(201);

  await expect(card).toContainText('Only 3 seats left');
  await expect(card).toContainText('2 just booked');

  expect(
    (await someoneElse.send('post', `/api/events/${event!.id}/book`, { tickets: 3 })).status(),
  ).toBe(201);
  await expect(
    card.getByRole('button', { name: `Join the waitlist for ${event!.name}` }),
  ).toBeVisible();

  const organiser = await apiAs(admin().email, admin().password);
  expect((await organiser.send('delete', `/api/events/${event!.id}`)).status()).toBe(204);
  await expect(card).toHaveCount(0);

  await someoneElse.api.dispose();
  await organiser.api.dispose();
  await context.close();
});
