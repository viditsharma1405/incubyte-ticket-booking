import { Router } from 'express';
import { z } from 'zod';
import type { Clock } from '../../shared/clock/clock.js';
import { eventNotFound } from '../../shared/errors/event-errors.js';
import { parseId } from '../../shared/http/ids.js';
import { parseInput, wholeNumber } from '../../shared/http/validation.js';
import { currentAuth, type AuthMiddleware } from '../auth/index.js';
import { toBookingDto } from './bookings.mapper.js';
import { bookingNotFound } from './bookings.rules.js';
import type { BookingsService } from './bookings.service.js';

/** Mounted at /api: owns /events/:id/book and /bookings/*. */
export function createBookingsRouter({
  bookings,
  auth,
  clock,
  maxTicketsPerBooking,
}: {
  bookings: BookingsService;
  auth: AuthMiddleware;
  clock: Clock;
  maxTicketsPerBooking: number;
}): Router {
  const router = Router();
  const { authenticate, requireCsrf } = auth;
  const bookSchema = z.object({ tickets: wholeNumber(1, maxTicketsPerBooking) });

  // Any role may book (AMB-18); validation runs before the event is looked up.
  router.post('/events/:id/book', authenticate, requireCsrf, async (req, res) => {
    const { tickets } = parseInput(bookSchema, req.body);
    const eventId = parseId(req.params['id'], eventNotFound);
    const booking = await bookings.book(currentAuth(req).user.id, eventId, tickets);
    res.status(201).json({ data: toBookingDto(booking, clock.now()) });
  });

  router.get('/bookings/me', authenticate, async (req, res) => {
    const list = await bookings.listMine(currentAuth(req).user.id);
    const now = clock.now();
    res.json({ data: list.map((booking) => toBookingDto(booking, now)) });
  });

  // Owner only, admins included (checked on the locked rows in the service). Body ignored.
  router.post('/bookings/:id/cancel', authenticate, requireCsrf, async (req, res) => {
    const bookingId = parseId(req.params['id'], bookingNotFound);
    const booking = await bookings.cancel(currentAuth(req).user.id, bookingId);
    res.json({ data: toBookingDto(booking, clock.now()) });
  });

  return router;
}
