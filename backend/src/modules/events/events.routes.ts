import { Router } from 'express';
import { eventNotFound } from '../../shared/errors/event-errors.js';
import { parseId } from '../../shared/http/ids.js';
import { parseInput } from '../../shared/http/validation.js';
import type { AuthMiddleware } from '../auth/index.js';
import { toEventDto } from './events.mapper.js';
import { createEventSchema, searchEventsSchema, updateEventSchema } from './events.schemas.js';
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

  // Registered before any '/:id' route so "search" is never taken for an id (EC-SRC-12).
  router.get('/search', authenticate, async (req, res) => {
    const found = await events.search(parseInput(searchEventsSchema, req.query));
    res.json({ data: found.map(toEventDto) });
  });

  router.post('/', ...admin, async (req, res) => {
    const event = await events.create(parseInput(createSchema, req.body));
    res.status(201).json({ data: toEventDto(event) });
  });

  // Registered after /search, so "search" is never taken for an id.
  router.get('/:id', authenticate, async (req, res) => {
    const event = await events.get(parseId(req.params['id'], eventNotFound));
    res.json({ data: toEventDto(event) });
  });

  router.put('/:id', ...admin, async (req, res) => {
    const changes = parseInput(updateEventSchema, req.body);
    const event = await events.update(parseId(req.params['id'], eventNotFound), changes);
    res.json({ data: toEventDto(event) });
  });

  router.delete('/:id', ...admin, async (req, res) => {
    await events.remove(parseId(req.params['id'], eventNotFound));
    res.status(204).end();
  });

  return router;
}
