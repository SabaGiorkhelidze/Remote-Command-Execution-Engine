import { AuthUser, Role } from "../types/auth";

/** A user as it may appear in an API response (never contains passwordHash). */
export interface PublicUser {
  id: number;
  username: string;
  email: string | null;
  role: Role;
  isActive: boolean;
  createdAt: Date;
}

export interface CreateUserInput {
  username: string;
  password: string;
  role?: Role;
  email?: string | null;
}

export interface UpdateUserInput {
  role?: Role;
  email?: string | null;
  isActive?: boolean;
  /** Kept for backward compatibility; POST /api/users/:id/reset-password is the dedicated route. */
  password?: string;
}

export interface UserListQuery {
  page: number;
  /** 1..100 */
  limit: number;
  role?: Role;
  isActive?: boolean;
}

export interface UserListPage {
  items: PublicUser[];
  page: number;
  limit: number;
  total: number;
}

/** Resolves a token's userId to the CURRENT identity (DB role), or null if the user is missing/inactive. */
export interface IIdentityLookup {
  findActiveIdentity(userId: number): Promise<AuthUser | null>;
}

export interface IUserService extends IIdentityLookup {
  /** Identity on a correct username/password pair of an ACTIVE user, otherwise null. */
  authenticate(username: string, password: string): Promise<AuthUser | null>;
  findByUsername(username: string): Promise<PublicUser | null>;
  /** Throws ConflictError (duplicate username), BadRequestError (password policy). */
  createUser(input: CreateUserInput): Promise<PublicUser>;
  listUsers(query: UserListQuery): Promise<UserListPage>;
  /** { id, username } of every user (incl. inactive), for pickers (history filter). */
  listUserOptions(): Promise<{ id: number; username: string }[]>;
  /**
   * `actorId` is the admin making the change. Throws NotFoundError, BadRequestError
   * (self-demotion / self-deactivation, password policy) or ConflictError (last active admin).
   * Returns the user before and after the change (for the admin action log).
   */
  updateUser(actorId: number, id: number, input: UpdateUserInput): Promise<{ user: PublicUser; previous: PublicUser }>;
  /** Admin reset. Throws NotFoundError, BadRequestError (password policy). */
  resetPassword(id: number, newPassword: string): Promise<PublicUser>;
  /** Self-service. Throws BadRequestError (wrong current password, password policy), NotFoundError. */
  changePassword(userId: number, currentPassword: string, newPassword: string): Promise<void>;
}
