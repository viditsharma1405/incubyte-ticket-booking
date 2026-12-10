import bcrypt from 'bcryptjs';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** False when `hash` is null (unknown user), after equivalent work to resist timing attacks. */
  verify(password: string, hash: string | null): Promise<boolean>;
}

export function createPasswordHasher(rounds: number): PasswordHasher {
  // A hash of a random throwaway value with the same cost, compared against for unknown users.
  const dummyHash = bcrypt.hashSync(crypto.randomUUID(), rounds);

  return {
    hash: (password) => bcrypt.hash(password, rounds),
    async verify(password, hash) {
      const matches = await bcrypt.compare(password, hash ?? dummyHash);
      return hash !== null && matches;
    },
  };
}
