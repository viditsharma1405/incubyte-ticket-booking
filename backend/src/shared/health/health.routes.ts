import { Router } from 'express';
import type { Database } from '../db/prisma.js';
import { AppError } from '../errors/app-error.js';
import { requestIdOf } from '../http/request-id.js';
import type { Logger } from '../logger.js';

/** Optional operational endpoint (api-design.md §7): reports whether the database answers. */
export function createHealthRouter(db: Database, logger: Logger): Router {
  const router = Router();
  router.get('/health', async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
    } catch (error) {
      logger.error('Health check: database unreachable', error, { requestId: requestIdOf(res) });
      throw new AppError(503, 'SERVICE_UNAVAILABLE', 'The database is unavailable.');
    }
    res.json({ data: { status: 'ok' } });
  });
  return router;
}
