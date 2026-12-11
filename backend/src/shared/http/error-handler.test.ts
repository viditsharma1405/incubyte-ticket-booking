import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../errors/app-error.js';
import { createErrorHandler } from './error-handler.js';

function fakeResponse() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    headersSent: false,
    headers: {} as Record<string, string>,
    locals: { requestId: 'req-42' } as Record<string, unknown>,
  };
  return Object.assign(res, {
    set(name: string, value: string) {
      res.headers[name] = value;
      return this;
    },
    status(code: number) {
      res.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      res.body = payload;
      return this;
    },
  });
}

function handle(error: unknown) {
  const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const res = fakeResponse();
  createErrorHandler(logger)(
    error,
    {} as Request,
    res as unknown as Response,
    (() => undefined) as NextFunction,
  );
  return { res, logger };
}

describe('error handler', () => {
  it('answers 503 with Retry-After when the database is busy, without internals (ISS-05)', () => {
    const busy = new Prisma.PrismaClientKnownRequestError('Unable to start a transaction', {
      code: 'P2028',
      clientVersion: 'test',
    });

    const { res, logger } = handle(busy);

    expect(res.statusCode).toBe(503);
    expect(res.headers).toEqual({ 'Retry-After': '1' });
    expect(res.body).toEqual({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The service is busy. Please try again in a moment.',
      },
    });
    expect(logger.warn).toHaveBeenCalledWith('Database busy', busy, { requestId: 'req-42' });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('maps an AppError to its status, code and message', () => {
    const { res, logger } = handle(
      new AppError(409, 'EVENT_STARTED', 'Event has already started.'),
    );

    expect(res.statusCode).toBe(409);
    expect(res.body).toEqual({
      error: { code: 'EVENT_STARTED', message: 'Event has already started.' },
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('includes details when an AppError carries them', () => {
    const details = [{ field: 'tickets', message: 'Must be at least 1' }];
    const { res } = handle(new AppError(400, 'VALIDATION_ERROR', 'Invalid request.', details));

    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Invalid request.', details },
    });
  });

  it('hides unexpected errors behind a generic 500 and logs them', () => {
    const { res, logger } = handle(new Error('connection string postgresql://user:secret@db'));

    expect(res.statusCode).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret');
    expect(logger.error).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledWith('Unhandled error', expect.any(Error), {
      requestId: 'req-42',
    });
  });

  it('treats non-Error throwables as unexpected', () => {
    const { res } = handle('a thrown string');

    expect(res.statusCode).toBe(500);
  });
});
