import { Router } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import type { AuthMiddleware } from '../auth/index.js';
import { listVenuesQuerySchema } from './venues.schemas.js';
import type { VenuesService } from './venues.service.js';

export function createVenuesRouter({
  venues,
  auth,
}: {
  venues: VenuesService;
  auth: AuthMiddleware;
}): Router {
  const router = Router();
  const { authenticate, requireRole } = auth;

  // Admin only: the event form's venue picker. A read, so no CSRF token (ADR-014).
  router.get('/', authenticate, requireRole('admin'), async (req, res) => {
    const options = await venues.list(parseInput(listVenuesQuerySchema, req.query));
    res.json({ data: options });
  });

  return router;
}
