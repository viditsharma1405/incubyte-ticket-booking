import type { UserRole } from '../../generated/prisma/enums.js';
import type { Database } from '../../shared/db/prisma.js';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  createdAt: Date;
}

export interface NewUser {
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
}

export interface UsersRepository {
  /** Rejects with a unique violation (P2002) if the email exists. */
  create(user: NewUser): Promise<UserRecord>;
  findByEmail(email: string): Promise<UserRecord | null>;
  findById(id: string): Promise<UserRecord | null>;
  update(
    id: string,
    changes: Partial<Pick<UserRecord, 'role' | 'passwordHash'>>,
  ): Promise<UserRecord>;
}

const columns = {
  id: true,
  name: true,
  email: true,
  passwordHash: true,
  role: true,
  createdAt: true,
} as const;

export function createUsersRepository(db: Database): UsersRepository {
  return {
    create: (user) => db.user.create({ data: user, select: columns }),
    findByEmail: (email) => db.user.findUnique({ where: { email }, select: columns }),
    findById: (id) => db.user.findUnique({ where: { id }, select: columns }),
    update: (id, changes) => db.user.update({ where: { id }, data: changes, select: columns }),
  };
}
