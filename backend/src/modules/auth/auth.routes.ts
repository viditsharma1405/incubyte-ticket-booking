import { Router } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import { toUserDto } from '../users/index.js';
import { setSessionCookies } from './auth.cookies.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export function createAuthRouter({
  auth,
  secureCookies,
}: {
  auth: AuthService;
  secureCookies: boolean;
}): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const user = await auth.register(input);
    res.status(201).json({ data: { user: toUserDto(user) } });
  });

  router.post('/login', async (req, res) => {
    const input = parseInput(loginSchema, req.body);
    const result = await auth.login(input);
    setSessionCookies(res, result, secureCookies);
    // The token travels only in the HttpOnly cookie, never in the body (ADR-007).
    res.json({ data: { user: toUserDto(result.user), expiresAt: result.expiresAt.toISOString() } });
  });

  return router;
}
