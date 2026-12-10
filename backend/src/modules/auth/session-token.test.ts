import jwt from 'jsonwebtoken';
import { describe, expect, it } from 'vitest';
import { createSessionTokens } from './session-token.js';

const SECRET = 's'.repeat(32);
const USER_ID = '3f0b1d9e-8a43-4c7e-9a52-1d2f6b7c8e90';
const START = new Date('2027-01-15T10:00:00.000Z');

function setup() {
  let now = START;
  const clock = { now: () => now };
  const tokens = createSessionTokens({ secret: SECRET, clock });
  const advance = (seconds: number) => {
    now = new Date(START.getTime() + seconds * 1000);
  };
  return { tokens, advance };
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('session tokens', () => {
  it('issues a token that expires one hour after the clock time', () => {
    const { tokens } = setup();

    const session = tokens.issue({ userId: USER_ID, role: 'user' });

    expect(session.expiresAt).toEqual(new Date('2027-01-15T11:00:00.000Z'));
    expect(session.jti).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('verifies its own token and returns the user id, jti and expiry', () => {
    const { tokens } = setup();
    const session = tokens.issue({ userId: USER_ID, role: 'admin' });

    expect(tokens.verify(session.token)).toEqual({
      userId: USER_ID,
      jti: session.jti,
      expiresAt: session.expiresAt,
    });
  });

  it('gives every session a different jti', () => {
    const { tokens } = setup();

    const first = tokens.issue({ userId: USER_ID, role: 'user' });
    const second = tokens.issue({ userId: USER_ID, role: 'user' });

    expect(first.jti).not.toBe(second.jti);
  });

  it('signs with HS256 and puts only sub, role, jti, iat and exp in the payload', () => {
    const { tokens } = setup();
    const { token } = tokens.issue({ userId: USER_ID, role: 'user' });

    const decoded = jwt.decode(token, { complete: true });

    expect(decoded?.header.alg).toBe('HS256');
    expect(Object.keys(decoded?.payload as object).sort()).toEqual([
      'exp',
      'iat',
      'jti',
      'role',
      'sub',
    ]);
  });

  it('accepts the token one second before it expires', () => {
    const { tokens, advance } = setup();
    const { token } = tokens.issue({ userId: USER_ID, role: 'user' });

    advance(3599);

    expect(tokens.verify(token)).not.toBeNull();
  });

  it('rejects the token once it has expired', () => {
    const { tokens, advance } = setup();
    const { token } = tokens.issue({ userId: USER_ID, role: 'user' });

    advance(3600);

    expect(tokens.verify(token)).toBeNull();
  });

  it('rejects a token signed with another secret', () => {
    const { tokens } = setup();
    const other = createSessionTokens({ secret: 'x'.repeat(32), clock: { now: () => START } });

    expect(tokens.verify(other.issue({ userId: USER_ID, role: 'user' }).token)).toBeNull();
  });

  it('rejects a token whose payload was changed after signing', () => {
    const { tokens } = setup();
    const [header, payload, signature] = tokens
      .issue({ userId: USER_ID, role: 'user' })
      .token.split('.');
    const claims = JSON.parse(Buffer.from(payload ?? '', 'base64url').toString()) as object;
    const forged = [header, base64url({ ...claims, role: 'admin' }), signature].join('.');

    expect(tokens.verify(forged)).toBeNull();
  });

  it('rejects an unsigned token (alg none)', () => {
    const { tokens } = setup();
    const exp = START.getTime() / 1000 + 3600;
    const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: USER_ID, role: 'admin', jti: 'x', exp })}.`;

    expect(tokens.verify(unsigned)).toBeNull();
  });

  it('rejects a token signed with the right secret but another algorithm (algorithm pinned)', () => {
    const { tokens } = setup();
    const token = jwt.sign({ role: 'user' }, SECRET, {
      algorithm: 'HS512',
      subject: USER_ID,
      jwtid: 'a-jti',
      expiresIn: 3600,
    });

    expect(tokens.verify(token)).toBeNull();
  });

  it.each([
    ['no jti', { subject: USER_ID }],
    ['a subject that is not a user id', { subject: 'admin', jwtid: 'a-jti' }],
    ['no subject', { jwtid: 'a-jti' }],
  ])('rejects a correctly signed token with %s', (_case, options) => {
    const { tokens } = setup();
    const iat = START.getTime() / 1000;
    const token = jwt.sign({ role: 'user', iat }, SECRET, {
      algorithm: 'HS256',
      expiresIn: 3600,
      ...options,
    });

    expect(tokens.verify(token)).toBeNull();
  });

  it('rejects a correctly signed token whose payload is a plain string', () => {
    const { tokens } = setup();

    expect(tokens.verify(jwt.sign(USER_ID, SECRET, { algorithm: 'HS256' }))).toBeNull();
  });

  it.each(['', 'not-a-jwt', 'a.b.c'])('rejects the malformed value %j', (value) => {
    const { tokens } = setup();

    expect(tokens.verify(value)).toBeNull();
  });
});
