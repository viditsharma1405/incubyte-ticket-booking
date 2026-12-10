import { Router } from 'express';
import { z } from 'zod';
import type { Event } from '../../generated/prisma/client.js';
import { eventNotFound } from '../../shared/errors/event-errors.js';
import { parseId } from '../../shared/http/ids.js';
import { parseInput } from '../../shared/http/validation.js';
import type { AuthMiddleware } from '../auth/index.js';
import type { InventoryService } from './inventory.service.js';

export function createInventoryRouter({
  inventory,
  auth,
  maxSeatsPerEvent,
  presentEvent,
}: {
  inventory: InventoryService;
  auth: AuthMiddleware;
  maxSeatsPerEvent: number;
  /** Event -> response DTO, injected so inventory does not depend on the events module. */
  presentEvent: (event: Event) => unknown;
}): Router {
  const router = Router();
  const { authenticate, requireCsrf, requireRole } = auth;
  const addSeatsSchema = z.object({
    seats: z
      .number({ error: 'must be a whole number' })
      .int('must be a whole number')
      .min(1, 'must be at least 1')
      .max(maxSeatsPerEvent, `must be at most ${maxSeatsPerEvent}`),
  });

  router.post(
    '/:id/add-seats',
    authenticate,
    requireCsrf,
    requireRole('admin'),
    async (req, res) => {
      const { seats } = parseInput(addSeatsSchema, req.body);
      const event = await inventory.addSeats(parseId(req.params['id'], eventNotFound), seats);
      res.json({ data: presentEvent(event) });
    },
  );

  return router;
}
