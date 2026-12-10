import { describe, expect, it } from 'vitest';
import { createCsrfTokens } from './csrf-token.js';

const csrf = createCsrfTokens('c'.repeat(32));
const JTI = '0d6c3f1e-2b7a-4f4e-8d51-9a3b2c1d0e4f';
const OTHER_JTI = 'b1e2c3d4-5f60-4a7b-8c9d-0e1f2a3b4c5d';

describe('CSRF tokens', () => {
  it('issues "<random>.<signature>" with 32 random bytes, different every time', () => {
    const first = csrf.issue(JTI);
    const second = csrf.issue(JTI);

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('accepts a request whose header equals the cookie and is signed for the session', () => {
    const token = csrf.issue(JTI);

    expect(csrf.verify({ header: token, cookie: token, jti: JTI })).toBe(true);
  });

  it('rejects a missing header', () => {
    const token = csrf.issue(JTI);

    expect(csrf.verify({ header: undefined, cookie: token, jti: JTI })).toBe(false);
  });

  it('rejects a missing cookie', () => {
    const token = csrf.issue(JTI);

    expect(csrf.verify({ header: token, cookie: undefined, jti: JTI })).toBe(false);
  });

  it('rejects a header that differs from the cookie, even if both are valid tokens', () => {
    expect(csrf.verify({ header: csrf.issue(JTI), cookie: csrf.issue(JTI), jti: JTI })).toBe(false);
  });

  it('rejects a token signed for another session (cookie tossing)', () => {
    const token = csrf.issue(OTHER_JTI);

    expect(csrf.verify({ header: token, cookie: token, jti: JTI })).toBe(false);
  });

  it('rejects a token signed with another secret', () => {
    const token = createCsrfTokens('x'.repeat(32)).issue(JTI);

    expect(csrf.verify({ header: token, cookie: token, jti: JTI })).toBe(false);
  });

  it('rejects a token whose random part was replaced', () => {
    const [, signature] = csrf.issue(JTI).split('.');
    const forged = `${'A'.repeat(43)}.${signature}`;

    expect(csrf.verify({ header: forged, cookie: forged, jti: JTI })).toBe(false);
  });

  it.each(['', 'no-dot', 'a.b.c', '.', `${'A'.repeat(43)}.`])(
    'rejects the malformed token %j',
    (token) => {
      expect(csrf.verify({ header: token, cookie: token, jti: JTI })).toBe(false);
    },
  );
});
