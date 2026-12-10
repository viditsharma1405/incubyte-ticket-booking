import { Router } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import type { AuthMiddleware } from '../auth/index.js';
import { toEventDto } from './events.mapper.js';
import { createEventSchema } from './events.schemas.js';
import type { EventsService } from './events.service.js';

export function createEventsRouter({
  events,
  auth,
  maxSeatsPerEvent,
}: {
  events: EventsService;
  auth: AuthMiddleware;
  maxSeatsPerEvent: number;
}): Router {
  const router = Router();
  const { authenticate, requireCsrf, requireRole } = auth;
  const admin = [authenticate, requireCsrf, requireRole('admin')];
  const createSchema = createEventSchema(maxSeatsPerEvent);

  router.get('/', authenticate, async (_req, res) => {
    const upcoming = await events.listUpcoming();
    res.json({ data: upcoming.map(toEventDto) });
  });

  router.post('/', ...admin, async (req, res) => {
    const event = await events.create(parseInput(createSchema, req.body));
    res.status(201).json({ data: toEventDto(event) });
  });

  return router;
}
