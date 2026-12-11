import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { admin, apiAs, createEvents, daysFromNow, logIn, registerUser } from './support';

/**
 * Responsive verification at phone, tablet and desktop widths: no page may scroll sideways,
 * and each key page is captured for the README (docs/screenshots) when UPDATE_SCREENSHOTS=1.
 */
const WIDTHS = [375, 768, 1280] as const;
const shots = fileURLToPath(new URL('../../docs/screenshots/', import.meta.url));
// Serial: the catalogue is seeded once; after a failure the other widths are skipped instead
// of re-seeding duplicate events in a new worker.
test.describe.configure({ mode: 'serial' });
let customer: { email: string; password: string };
let rockId = '';
const derbyStart = daysFromNow(5);
const localInput = (date: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

test.beforeAll(async () => {
  const events = await createEvents([
    {
      name: 'Indie Rock Night',
      venue: 'Jio World Garden',
      city: 'Mumbai',
      category: 'concert',
      ticketPrice: '49.90',
      seatsAvailable: 120,
      startsAt: daysFromNow(7),
    },
    {
      name: 'Web Engineering Summit',
      venue: 'Bharat Mandapam',
      city: 'New Delhi',
      category: 'conference',
      ticketPrice: '199.00',
      seatsAvailable: 300,
      startsAt: daysFromNow(14),
    },
    {
      name: 'City Derby',
      venue: 'Wankhede Stadium',
      city: 'Mumbai',
      category: 'sports',
      ticketPrice: '35.00',
      seatsAvailable: 8,
      startsAt: derbyStart,
    },
    {
      name: 'Hamlet Under the Stars',
      venue: 'NCPA Jamshed Bhabha Theatre',
      city: 'Mumbai',
      category: 'theatre',
      ticketPrice: '0.00',
      seatsAvailable: 60,
      startsAt: daysFromNow(21),
    },
    {
      name: 'Jazz by the Bay',
      venue: 'Royal Opera House',
      city: 'Mumbai',
      category: 'concert',
      ticketPrice: '75.00',
      seatsAvailable: 2,
      startsAt: daysFromNow(3),
    },
    {
      name: 'Classic Film Marathon',
      venue: 'Siri Fort Auditorium',
      city: 'New Delhi',
      category: 'theatre',
      ticketPrice: '15.00',
      seatsAvailable: 40,
      startsAt: daysFromNow(9),
    },
  ]);
  const byName = Object.fromEntries(events.map((event) => [event.name, event.id]));
  rockId = byName['Indie Rock Night']!;

  customer = await registerUser('Priya');
  const me = await apiAs(customer.email, customer.password);
  const book = (name: string, tickets: number) =>
    me.send('post', `/api/events/${byName[name]}/book`, { tickets });
  await book('Indie Rock Night', 2);
  await book('Jazz by the Bay', 2); // sells the event out
  const derby = (await (await book('City Derby', 1)).json()) as { data: { id: string } };
  await me.send('post', `/api/bookings/${derby.data.id}/cancel`);
  await book('Classic Film Marathon', 3);
  await me.api.dispose();

  const owner = await apiAs(admin().email, admin().password);
  await owner.send('delete', `/api/events/${byName['Classic Film Marathon']}`); // -> "Event removed"
  await owner.api.dispose();
});

async function capture(page: Page, name: string, width: number, fullPage = true) {
  await page.evaluate(() => document.fonts.ready);
  // Let the entrance animations (staggered tickets, headline, dialogs) finish first.
  await page.waitForTimeout(1600);
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `${name} scrolls sideways at ${width}px`).toBeLessThanOrEqual(width);
  // Every run checks the layout; images are rewritten only on request (they differ per run).
  if (process.env['UPDATE_SCREENSHOTS'] === '1') {
    await page.screenshot({
      path: `${shots}${name}-${width}.png`,
      fullPage,
      animations: 'disabled',
    });
  }
}

for (const width of WIDTHS) {
  test(`key pages at ${width}px`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Log in' })).toBeVisible();
    await capture(page, 'login', width);

    await logIn(page, customer.email, customer.password);
    await expect(page.getByRole('article', { name: 'Indie Rock Night' })).toBeVisible();
    await capture(page, 'events', width);

    await page
      .getByRole('article', { name: 'Indie Rock Night' })
      .getByRole('button', { name: 'Book Indie Rock Night' })
      .click();
    await page
      .getByRole('dialog', { name: 'Book tickets' })
      .getByLabel('Number of tickets')
      .fill('2');
    await capture(page, 'booking-dialog', width, false); // the dialog is a fixed overlay
    await page.keyboard.press('Escape');

    await page.goto(`/events/${rockId}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Indie Rock Night' })).toBeVisible();
    await capture(page, 'event-details', width);

    await page.goto('/bookings');
    await expect(page.getByRole('article', { name: 'Classic Film Marathon' })).toContainText(
      'Event removed',
    );
    await capture(page, 'my-bookings', width);

    const adminContext = await browser.newContext({ viewport: { width, height: 900 } });
    const adminPage = await adminContext.newPage();
    await logIn(adminPage, admin().email, admin().password);
    await adminPage.goto('/admin');
    await expect(adminPage.getByRole('row', { name: /Indie Rock Night/ })).toBeVisible();
    await capture(adminPage, 'admin-dashboard', width);
    await adminPage.goto('/admin/events/new');
    await expect(adminPage.getByRole('heading', { name: 'New event' })).toBeVisible();
    await capture(adminPage, 'admin-new-event', width);
    // The venue picker on the derby's date: Wankhede Stadium is booked (ADR-019).
    await adminPage.getByLabel('Date and time').fill(localInput(derbyStart));
    await adminPage.getByRole('combobox', { name: 'Venue' }).fill('stadium');
    const wankhede = adminPage.getByRole('option', { name: /Wankhede Stadium, Mumbai/ });
    await expect(wankhede).toHaveAttribute('aria-disabled', 'true');
    await wankhede.scrollIntoViewIfNeeded();
    await capture(adminPage, 'admin-venue-picker', width);
    await adminContext.close();
  });
}
