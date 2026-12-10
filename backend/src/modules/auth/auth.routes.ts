import { Router } from 'express';
import { parseInput } from '../../shared/http/validation.js';
import { toUserDto } from '../users/index.js';
import { registerSchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export function createAuthRouter({ auth }: { auth: AuthService }): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const input = parseInput(registerSchema, req.body);
    const user = await auth.register(input);
    res.status(201).json({ data: { user: toUserDto(user) } });
  });

  return router;
}
