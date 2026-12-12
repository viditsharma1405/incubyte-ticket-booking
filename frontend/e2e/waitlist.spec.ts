import { expect, test } from '@playwright/test';
import { admin, apiAs, createEvents, logIn, registerUser, unique } from './support';

/*
 * The waitlist end to end (FR-WL-01...06, FR-FE-20/21): real browser, real API and the real
 * background worker (polling every 200 ms here, EMAIL_PROVIDER=log so no email leaves the
 * machine). A notification holds nothing: the customer books through the normal flow.
 */
test('a customer joins a sold-out event, is notified when a ticket comes back, and books it', async ({
  page,
}) => {
  const [event] = await createEvents([{ name: `Waitlist ${unique('n')}`, seatsAvailable: 1 }]);
  const holder = await registerUser('Holder');
  const fan = await registerUser('Fan');
  const holderApi = await apiAs(holder.email, holder.password);
  const held = await holderApi.send('post', `/api/events/${event!.id}/book`, { tickets: 1 });
  expect(held.status()).toBe(201);
  const heldId = ((await held.json()) as { data: { id: string } }).data.id;

  await logIn(page, fan.email, fan.password);
  await page.goto(`/events/${event!.id}`);
  await expect(page.getByRole('button', { name: 'Sold out' })).toBeDisabled();
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  const joined = page.getByRole('status', { name: 'Waitlist' });
  await expect(joined).toContainText('#1 in line');
  await expect(joined).toContainText('not held');

  await joined.getByRole('link', { name: 'My Waitlist' }).click();
  const entry = page.getByRole('article', { name: event!.name });
  await expect(entry).toContainText('#1 in line');

  // The ticket comes back; the worker notifies the first customer in line.
  expect((await holderApi.send('post', `/api/bookings/${heldId}/cancel`)).status()).toBe(200);
  await expect(async () => {
    await page.reload();
    await expect(entry).toContainText('Tickets are available', { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await expect(entry).toContainText('not held');

  await entry.getByRole('link', { name: 'Book now' }).click();
  await page.getByRole('button', { name: /^Book tickets/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Book tickets' });
  await dialog.getByRole('button', { name: 'Confirm booking' }).click();
  await expect(page.getByRole('dialog', { name: 'Booking confirmed' })).toBeVisible();

  await page.goto('/waitlist');
  await expect(page.getByRole('article', { name: event!.name })).toContainText('Booked');
  await holderApi.api.dispose();
});

test('a customer can leave a waitlist', async ({ page }) => {
  const [event] = await createEvents([{ name: `Leave ${unique('n')}`, seatsAvailable: 0 }]);
  const fan = await registerUser('Leaver');

  await logIn(page, fan.email, fan.password);
  await page.goto(`/events/${event!.id}`);
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  await expect(page.getByRole('status', { name: 'Waitlist' })).toContainText('#1 in line');

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'My Waitlist' })
    .click();
  const entry = page.getByRole('article', { name: event!.name });
  await entry.getByRole('button', { name: 'Leave waitlist' }).click();
  await expect(page.getByText(`You've left the waitlist for ${event!.name}.`)).toBeVisible();
  await expect(entry).toContainText('You left this waitlist');
  await expect(entry.getByRole('button', { name: 'Leave waitlist' })).toHaveCount(0);
});

test('an admin can join a waitlist but is never offered Book', async ({ page }) => {
  const [event] = await createEvents([{ name: `Admin WL ${unique('n')}`, seatsAvailable: 0 }]);

  await logIn(page, admin().email, admin().password);
  await page.goto(`/events/${event!.id}`);
  await expect(page.getByText(/admin accounts can't book tickets/i)).toBeVisible();
  await page.getByRole('button', { name: 'Join the waitlist' }).click();
  await expect(page.getByRole('status', { name: 'Waitlist' })).toContainText(
    "you won't be notified",
  );
  await expect(page.getByRole('button', { name: /book/i })).toHaveCount(0);

  // Seats come back: admins are skipped, so the event stays on open sale with no window.
  const organiser = await apiAs(admin().email, admin().password);
  expect(
    (await organiser.send('post', `/api/events/${event!.id}/add-seats`, { seats: 2 })).status(),
  ).toBe(200);
  await page.goto('/waitlist');
  const entry = page.getByRole('article', { name: event!.name });
  await expect(entry).toContainText("you won't be notified");
  await page.waitForTimeout(1000); // several worker ticks
  await page.reload();
  await expect(entry).toContainText('Waiting');
  await organiser.api.dispose();
});
