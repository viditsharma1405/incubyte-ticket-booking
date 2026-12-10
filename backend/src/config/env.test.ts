import { describe, expect, it } from 'vitest';
import { ConfigError, parseEnv } from './env.js';

const validEnv = {
  DATABASE_URL: 'postgresql://user:secret@localhost:5433/ticket_booking?schema=public',
};

describe('parseEnv', () => {
  it('applies defaults for NODE_ENV and PORT', () => {
    const env = parseEnv(validEnv);

    expect(env).toEqual({
      NODE_ENV: 'development',
      PORT: 3000,
      DATABASE_URL: validEnv.DATABASE_URL,
    });
  });

  it('coerces PORT from a string', () => {
    expect(parseEnv({ ...validEnv, PORT: '8080' }).PORT).toBe(8080);
  });

  it('accepts the postgres:// scheme', () => {
    const url = 'postgres://user:secret@localhost:5433/db';
    expect(parseEnv({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it('ignores unrelated variables', () => {
    expect(parseEnv({ ...validEnv, HOME: '/home/someone' })).not.toHaveProperty('HOME');
  });

  it.each([
    ['DATABASE_URL is missing', {}, 'DATABASE_URL'],
    [
      'DATABASE_URL is not PostgreSQL',
      { DATABASE_URL: 'mysql://u:p@localhost/db' },
      'DATABASE_URL',
    ],
    ['DATABASE_URL is not a URL', { DATABASE_URL: 'not a url' }, 'DATABASE_URL'],
    ['PORT is not a number', { ...validEnv, PORT: 'abc' }, 'PORT'],
    ['PORT is out of range', { ...validEnv, PORT: '70000' }, 'PORT'],
    ['NODE_ENV is unknown', { ...validEnv, NODE_ENV: 'staging' }, 'NODE_ENV'],
  ])('rejects configuration when %s', (_case, source, variable) => {
    expect(() => parseEnv(source)).toThrow(ConfigError);
    expect(() => parseEnv(source)).toThrow(variable);
  });

  it('never echoes secret values in the error message', () => {
    const source = { DATABASE_URL: 'mysql://user:topsecret@localhost/db' };
    expect(() => parseEnv(source)).toThrow(
      expect.objectContaining({
        message: expect.not.stringContaining('topsecret') as unknown,
      }) as Error,
    );
  });
});
