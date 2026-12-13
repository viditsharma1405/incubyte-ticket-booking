import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import express, { type RequestHandler, type Router } from 'express';

/**
 * Serves the built single-page app from the API's own origin (ADR-029), so the
 * browser, the cookies and the live stream all share one address without a proxy.
 *
 * - `/assets/*` are content-hashed by Vite: cached for a year, immutable; a missing
 *   one is a 404 (never the page, which would hide a broken deploy).
 * - Other files in the build (favicon, …) are served with a short cache.
 * - Any other GET or HEAD outside `/api` answers `index.html`, uncached, so client
 *   routes such as `/events/123` survive a reload.
 */
export function createFrontendStatic(distDir: string): Router {
  const root = resolve(distDir);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) {
    throw new Error('FRONTEND_DIST_DIR has no index.html; build the frontend first');
  }

  const router = express.Router();
  router.use(
    '/assets',
    express.static(join(root, 'assets'), {
      immutable: true,
      maxAge: '1y',
      index: false,
    }),
  );
  router.use(express.static(root, { index: false, maxAge: '1h' }));

  const sendApp: RequestHandler = (req, res, next) => {
    if (
      (req.method !== 'GET' && req.method !== 'HEAD') ||
      req.path.startsWith('/api') ||
      req.path.startsWith('/assets/')
    ) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile, { cacheControl: false });
  };
  router.use(sendApp);
  return router;
}
