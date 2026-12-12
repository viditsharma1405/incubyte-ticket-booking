import { Router, type Request } from 'express';
import { eventNotFound } from '../../shared/errors/event-errors.js';
import { parseId } from '../../shared/http/ids.js';
import { currentAuth, type AuthMiddleware } from '../auth/index.js';
import { toWaitlistEntryDto } from './waitlist.mapper.js';
import { waitlistEntryNotFound } from './waitlist.rules.js';
import type { Caller, WaitlistService } from './waitlist.service.js';

/**
 * Mounted at /api: owns /events/:id/waitlist and /waitlist/* (endpoints 18-20). Customers and
 * admins alike (AMB-36); bodies are ignored. There is no endpoint that sends email.
 */
export function createWaitlistRouter({
  waitlist,
  auth,
}: {
  waitlist: WaitlistService;
  auth: AuthMiddleware;
}): Router {
  const router = Router();
  const { authenticate, requireCsrf } = auth;
  const caller = (req: Request): Caller => {
    const { user } = currentAuth(req);
    return { id: user.id, role: user.role };
  };

  router.post('/events/:id/waitlist', authenticate, requireCsrf, async (req, res) => {
    const eventId = parseId(req.params['id'], eventNotFound);
    const view = await waitlist.join(caller(req), eventId);
    res.status(201).json({ data: toWaitlistEntryDto(view) });
  });

  router.get('/waitlist/me', authenticate, async (req, res) => {
    const views = await waitlist.listMine(caller(req));
    res.json({ data: views.map(toWaitlistEntryDto) });
  });

  router.delete('/waitlist/:id', authenticate, requireCsrf, async (req, res) => {
    await waitlist.leave(caller(req), parseId(req.params['id'], waitlistEntryNotFound));
    res.status(204).end();
  });

  return router;
}
