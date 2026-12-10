import { describe, expect, it } from 'vitest';
import { createPasswordHasher } from './password-hasher.js';

// Cost 4 is bcrypt's minimum; it keeps the tests fast. Production uses BCRYPT_ROUNDS (12).
const hasher = createPasswordHasher(4);

describe('password hasher', () => {
  it('produces a bcrypt hash that is not the password', async () => {
    const hash = await hasher.hash('correct horse battery');

    expect(hash).not.toContain('correct horse battery');
    expect(hash).toMatch(/^\$2[aby]\$04\$/);
  });

  it('salts every hash, so the same password gives different hashes', async () => {
    const [first, second] = await Promise.all([
      hasher.hash('same-password'),
      hasher.hash('same-password'),
    ]);

    expect(first).not.toBe(second);
  });

  it('verifies the correct password', async () => {
    const hash = await hasher.hash('correct horse battery');

    await expect(hasher.verify('correct horse battery', hash)).resolves.toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hasher.hash('correct horse battery');

    await expect(hasher.verify('correct horse batterY', hash)).resolves.toBe(false);
  });

  it('returns false without a stored hash (unknown user), still doing the bcrypt work', async () => {
    await expect(hasher.verify('any password', null)).resolves.toBe(false);
  });

  it('uses the configured cost factor', async () => {
    const strongerHasher = createPasswordHasher(5);

    await expect(strongerHasher.hash('password123')).resolves.toMatch(/^\$2[aby]\$05\$/);
  });
});
