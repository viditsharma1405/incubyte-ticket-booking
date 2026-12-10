import type { UserRecord } from './users.repository.js';

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: UserRecord['role'];
  createdAt: string;
}

/** The public shape of a user (api-design.md section 2). Never includes the password hash. */
export function toUserDto(user: UserRecord): UserDto {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}
