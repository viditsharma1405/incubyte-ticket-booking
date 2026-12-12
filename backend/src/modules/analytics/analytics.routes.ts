import { Router } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import type { AuthMiddleware } from '../auth/index.js';
import { analyticsQuerySchema, trendsQuerySchema } from './analytics.schemas.js';
import type { AnalyticsService } from './analytics.service.js';

/** GET /api/admin/analytics/*: admin only, read-only, so no CSRF token (ADR-014, ADR-026). */
export function createAnalyticsRouter({
  analytics,
  auth,
}: {
  analytics: AnalyticsService;
  auth: AuthMiddleware;
}): Router {
  const router = Router();
  router.use(auth.authenticate, auth.requireRole('admin'));

  router.get('/overview', async (req, res) => {
    res.json({ data: await analytics.overview(parseInput(analyticsQuerySchema, req.query)) });
  });
  router.get('/events', async (req, res) => {
    res.json({ data: await analytics.events(parseInput(analyticsQuerySchema, req.query)) });
  });
  router.get('/trends', async (req, res) => {
    res.json({ data: await analytics.trends(parseInput(trendsQuerySchema, req.query)) });
  });
  router.get('/waitlist', async (req, res) => {
    res.json({ data: await analytics.waitlist(parseInput(analyticsQuerySchema, req.query)) });
  });

  return router;
}
