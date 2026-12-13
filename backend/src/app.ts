import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { Env } from './config/env.js';
import {
  createAuthMiddleware,
  createAuthRouter,
  createAuthService,
  createCsrfTokens,
  createPasswordHasher,
  createSessionTokens,
} from './modules/auth/index.js';
import {
  createEventsRepository,
  createEventsRouter,
  createEventsService,
  toEventDto,
} from './modules/events/index.js';
import {
  createInventoryRepository,
  createInventoryRouter,
  createInventoryService,
} from './modules/inventory/index.js';
import {
  createBookingsRepository,
  createBookingsRouter,
  createBookingsService,
} from './modules/bookings/index.js';
import {
  createLiveRouter,
  createLiveStreams,
  createSeatHub,
  type LiveStreams,
  type SeatFeed,
} from './modules/live/index.js';
import { createUsersRepository } from './modules/users/index.js';
import {
  createWaitlistHooks,
  createWaitlistRepository,
  createWaitlistRouter,
  createWaitlistService,
  toWaitlistEntryDto,
} from './modules/waitlist/index.js';
import {
  createVenuesRepository,
  createVenuesRouter,
  createVenuesService,
} from './modules/venues/index.js';
import {
  createAnalyticsRepository,
  createAnalyticsRouter,
  createAnalyticsService,
} from './modules/analytics/index.js';
import { systemClock, type Clock } from './shared/clock/clock.js';
import type { Database } from './shared/db/prisma.js';
import { createHealthRouter } from './shared/health/health.routes.js';
import { createErrorHandler, notFoundHandler } from './shared/http/error-handler.js';
import { createOriginCheck } from './shared/http/origin-check.js';
import { createRateLimiter } from './shared/http/rate-limit.js';
import { createJsonLogger, type Logger } from './shared/logger.js';
import { requestId } from './shared/http/request-id.js';
import { createFrontendStatic } from './shared/http/frontend-static.js';

export interface AppDependencies {
  db: Database;
  config: Env;
  clock?: Clock | undefined;
  logger?: Logger;
  /** Source of live seat changes; server.ts passes the PostgreSQL LISTEN feed (ADR-022). */
  seatFeed?: SeatFeed | undefined;
  /** Open live streams; server.ts keeps a handle to end them on shutdown. */
  liveStreams?: LiveStreams;
}

/**
 * Builds the Express application from explicit dependencies (ADR-011).
 * Starting the HTTP server is separate (server.ts), so tests can use the app directly.
 */
export function createApp({
  db,
  config,
  clock = systemClock,
  logger = createJsonLogger(),
  seatFeed = createSeatHub(),
  liveStreams = createLiveStreams({
    max: config.LIVE_MAX_STREAMS,
    maxPerUser: config.LIVE_MAX_STREAMS_PER_USER,
  }),
}: AppDependencies): Express {
  const users = createUsersRepository(db);
  const hasher = createPasswordHasher(config.BCRYPT_ROUNDS);
  const sessions = createSessionTokens({ secret: config.JWT_SECRET, clock });
  const csrf = createCsrfTokens(config.CSRF_SECRET);
  const auth = createAuthService({ users, hasher, sessions, csrf });
  const authMiddleware = createAuthMiddleware({ sessions, csrf, users });
  const { authenticate } = authMiddleware;
  const venues = createVenuesService({ db, venues: createVenuesRepository() });
  const events = createEventsService({
    db,
    events: createEventsRepository(db),
    venues,
    clock,
  });
  const inventoryRepository = createInventoryRepository();
  const waitlistRepository = createWaitlistRepository(db);
  // The waitlist's part of book, cancel and add-seats, run inside their transactions (ADR-024).
  const waitlistHooks = createWaitlistHooks({ waitlist: waitlistRepository });
  const inventory = createInventoryService({
    db,
    inventory: inventoryRepository,
    clock,
    maxSeatsPerEvent: config.MAX_SEATS_PER_EVENT,
    hooks: waitlistHooks,
  });
  const waitlist = createWaitlistService({
    db,
    waitlist: waitlistRepository,
    inventory: inventoryRepository,
    clock,
    maxActiveEntries: config.WAITLIST_MAX_ACTIVE_PER_USER,
  });
  const bookings = createBookingsService({
    db,
    bookings: createBookingsRepository(db),
    inventory: inventoryRepository,
    clock,
    hooks: waitlistHooks,
  });

  const analytics = createAnalyticsService({
    analytics: createAnalyticsRepository(db),
    clock,
    maxRangeDays: config.ANALYTICS_MAX_RANGE_DAYS,
  });

  const app = express();
  app.disable('x-powered-by');
  // ISS-06: req.ip (used by the rate limits) honours X-Forwarded-For only from trusted proxies.
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(requestId);
  app.use(helmet());
  app.use('/api', createRateLimiter({ windowMs: 15 * 60_000, limit: config.API_RATE_LIMIT_MAX }));
  // First check of every request (api-design 1.2): cheap, and it needs no body or session.
  app.use(createOriginCheck(config.APP_ORIGIN));
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  app.use('/api', createHealthRouter(db, logger));
  app.use(
    '/api/auth',
    createAuthRouter({
      auth,
      csrf,
      authenticate,
      // Shared by register and login: slows down password guessing and mass sign-ups.
      credentialsLimiter: createRateLimiter({
        windowMs: 60_000,
        limit: config.AUTH_RATE_LIMIT_MAX,
      }),
      secureCookies: config.COOKIE_SECURE,
      demoAdminEmail: config.DEMO_ADMIN_LOGIN ? config.DEMO_ADMIN_EMAIL : undefined,
    }),
  );
  app.use('/api/venues', createVenuesRouter({ venues, auth: authMiddleware }));
  app.use(
    '/api/events',
    createEventsRouter({
      events,
      auth: authMiddleware,
      maxSeatsPerEvent: config.MAX_SEATS_PER_EVENT,
    }),
  );
  app.use(
    '/api/events',
    createInventoryRouter({
      inventory,
      auth: authMiddleware,
      maxSeatsPerEvent: config.MAX_SEATS_PER_EVENT,
      presentEvent: toEventDto,
    }),
  );
  app.use(
    '/api/live',
    createLiveRouter({
      feed: seatFeed,
      streams: liveStreams,
      db,
      clock,
      auth: authMiddleware,
      logger,
      maxLifetimeMs: config.LIVE_STREAM_MAX_SECONDS * 1000,
      listWaitlist: async (user) => (await waitlist.listMine(user)).map(toWaitlistEntryDto),
    }),
  );
  app.use(
    '/api',
    createBookingsRouter({
      bookings,
      auth: authMiddleware,
      clock,
      maxTicketsPerBooking: config.MAX_TICKETS_PER_BOOKING,
    }),
  );

  app.use('/api', createWaitlistRouter({ waitlist, auth: authMiddleware }));
  app.use('/api/admin/analytics', createAnalyticsRouter({ analytics, auth: authMiddleware }));

  if (config.FRONTEND_DIST_DIR) {
    app.use(createFrontendStatic(config.FRONTEND_DIST_DIR));
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));
  return app;
}
