import { AuthUser, Role } from "../types/auth";

/** A user as it may appear in an API response (never contains passwordHash). */
export interface PublicUser {
  id: number;
  username: string;
  email: string | null;
  role: Role;
}

export interface CreateUserInput {
  username: string;
  password: string;
  role?: Role;
  email?: string | null;
}

export interface UpdateUserInput {
  role?: Role;
  password?: string;
  email?: string | null;
}

export interface IUserService {
  /** Returns the identity on a correct username/password pair, otherwise null. */
  authenticate(username: string, password: string): Promise<AuthUser | null>;
  findByUsername(username: string): Promise<PublicUser | null>;
  createUser(input: CreateUserInput): Promise<PublicUser>;
  listUsers(): Promise<PublicUser[]>;
  /** { id, username } of every user, for pickers (history filter). */
  listUserOptions(): Promise<{ id: number; username: string }[]>;
  /** Throws NotFoundError when the user does not exist. */
  updateUser(id: number, input: UpdateUserInput): Promise<PublicUser>;
}
