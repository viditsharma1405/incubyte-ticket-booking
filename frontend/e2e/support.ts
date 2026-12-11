import { expect, request, type Page } from '@playwright/test';

export const APP_URL = 'http://localhost:4173';
export const PASSWORD = 'correct-horse-battery';
let counter = 0;

export function unique(tag: string): string {
  counter += 1;
  return `${tag}-${Date.now().toString(36)}-${counter}`.toUpperCase();
}

export function admin() {
  return { email: process.env['E2E_ADMIN_EMAIL']!, password: process.env['E2E_ADMIN_PASSWORD']! };
}

/** A start time `days` from now, at 19:30 local time. */
export function daysFromNow(days: number): Date {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(19, 30, 0, 0);
  return date;
}

/** An API client with its own cookie jar, logged in, sending the CSRF token like the SPA does. */
export async function apiAs(email: string, password: string) {
  const api = await request.newContext({ baseURL: APP_URL });
  const login = await api.post('/api/auth/login', { data: { email, password } });
  expect(login.status(), await login.text()).toBe(200);
  const state = await api.storageState();
  const csrf = state.cookies.find((cookie) => cookie.name === 'tb_csrf')!.value;
  const send = (method: 'post' | 'put' | 'delete', path: string, data?: unknown) =>
    api[method](path, { data, headers: { 'X-CSRF-Token': csrf } });
  return { api, csrf, send };
}

export async function registerUser(name: string): Promise<{ email: string; password: string }> {
  const email = `${unique(name).toLowerCase()}@example.com`;
  const api = await request.newContext({ baseURL: APP_URL });
  const response = await api.post('/api/auth/register', {
    data: { name, email, password: PASSWORD },
  });
  expect(response.status(), await response.text()).toBe(201);
  await api.dispose();
  return { email, password: PASSWORD };
}

export interface EventSeed {
  name: string;
  /** A listed venue (or a new one) by name and city; by default a new venue per event. */
  venue?: string;
  city?: string;
  category?: 'concert' | 'conference' | 'sports' | 'theatre';
  startsAt?: Date;
  ticketPrice?: string;
  seatsAvailable?: number;
}

export async function createEvents(seeds: EventSeed[]) {
  const { api, send } = await apiAs(admin().email, admin().password);
  const created: { id: string; name: string; code: string }[] = [];
  for (const [index, { venue, city, ...seed }] of seeds.entries()) {
    // newVenue reuses a listed venue with the same name and city (ADR-019).
    const response = await send('post', '/api/events', {
      code: unique('EV'),
      newVenue: { name: venue ?? `Hall ${unique('v')}`, city: city ?? 'Pune' },
      category: 'concert',
      ticketPrice: '25.00',
      seatsAvailable: 50,
      ...seed,
      startsAt: (seed.startsAt ?? daysFromNow(10 + index)).toISOString(),
    });
    expect(response.status(), await response.text()).toBe(201);
    created.push(
      ((await response.json()) as { data: { id: string; name: string; code: string } }).data,
    );
  }
  await api.dispose();
  return created;
}

export async function logIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('button', { name: 'Log out' })).toBeVisible();
}
