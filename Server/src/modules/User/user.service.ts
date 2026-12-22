import bcrypt from "bcryptjs";
import { FindOptionsWhere, Repository } from "typeorm";
import { User } from "../../Entity/User";
import { AuthUser } from "../../types/auth";
import {
  CreateUserInput,
  IUserService,
  PublicUser,
  UpdateUserInput,
  UserListPage,
  UserListQuery,
} from "../../Interfaces/IUserService";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";

const BCRYPT_ROUNDS = 10;
export const MIN_PASSWORD_LENGTH = 8;
/** bcrypt only uses the first 72 bytes; longer passwords are refused instead of silently truncated. */
export const MAX_PASSWORD_BYTES = 72;
// Compared against when the username does not exist, so both paths cost one bcrypt compare.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_ROUNDS);

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    username: user.username,
    email: user.email ?? null,
    role: user.role,
    isActive: user.isActive,
    createdAt: user.createdAt,
  };
}

/** Password policy, enforced for create, admin reset and self-service change (and the seed script). */
export function assertPasswordPolicy(password: string): void {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    throw new BadRequestError(`Password must be at most ${MAX_PASSWORD_BYTES} bytes`);
  }
}

export class UserService implements IUserService {
  constructor(private repo: Repository<User>) {}

  async authenticate(username: string, password: string): Promise<AuthUser | null> {
    const user = await this.repo.findOne({
      where: { username },
      select: { id: true, username: true, role: true, isActive: true, passwordHash: true },
    });

    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.isActive) return null;

    return { userId: user.id, username: user.username, role: user.role };
  }

  async findActiveIdentity(userId: number): Promise<AuthUser | null> {
    const user = await this.repo.findOne({
      where: { id: userId },
      select: { id: true, username: true, role: true, isActive: true },
    });
    if (!user || !user.isActive) return null;
    return { userId: user.id, username: user.username, role: user.role };
  }

  async findByUsername(username: string): Promise<PublicUser | null> {
    const user = await this.repo.findOne({ where: { username } });
    return user ? toPublicUser(user) : null;
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
    assertPasswordPolicy(input.password);
    if (await this.repo.findOne({ where: { username: input.username } })) {
      throw new ConflictError(`User '${input.username}' already exists`);
    }
    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    const saved = await this.repo.save(
      this.repo.create({
        username: input.username,
        passwordHash,
        role: input.role ?? "viewer",
        email: input.email ?? null,
        isActive: true,
      })
    );
    return toPublicUser(saved);
  }

  async listUsers(query: UserListQuery): Promise<UserListPage> {
    const where: FindOptionsWhere<User> = {};
    if (query.role !== undefined) where.role = query.role;
    if (query.isActive !== undefined) where.isActive = query.isActive;

    const [rows, total] = await this.repo.findAndCount({
      where,
      order: { id: "ASC" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });
    return { items: rows.map(toPublicUser), page: query.page, limit: query.limit, total };
  }

  async listUserOptions(): Promise<{ id: number; username: string }[]> {
    const users = await this.repo.find({ order: { username: "ASC" } });
    return users.map((u) => ({ id: u.id, username: u.username }));
  }

  async updateUser(actorId: number, id: number, input: UpdateUserInput): Promise<{ user: PublicUser; previous: PublicUser }> {
    const user = await this.findOrFail(id);
    const previous = toPublicUser(user);

    const demoting = user.role === "admin" && input.role !== undefined && input.role !== "admin";
    const deactivating = user.isActive && input.isActive === false;

    if (actorId === id && (demoting || deactivating)) {
      throw new BadRequestError("You cannot demote or deactivate your own account");
    }
    if (user.role === "admin" && user.isActive && (demoting || deactivating)) {
      // The target is an active admin; the count includes them.
      const activeAdmins = await this.repo.count({ where: { role: "admin", isActive: true } });
      if (activeAdmins <= 1) {
        throw new ConflictError("Cannot demote or deactivate the last active admin");
      }
    }

    if (input.role !== undefined) user.role = input.role;
    if (input.email !== undefined) user.email = input.email;
    if (input.isActive !== undefined) user.isActive = input.isActive;
    if (input.password !== undefined) {
      assertPasswordPolicy(input.password);
      user.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    }
    return { user: toPublicUser(await this.repo.save(user)), previous };
  }

  async resetPassword(id: number, newPassword: string): Promise<PublicUser> {
    assertPasswordPolicy(newPassword);
    const user = await this.findOrFail(id);
    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    return toPublicUser(await this.repo.save(user));
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string): Promise<void> {
    const user = await this.repo.findOne({
      where: { id: userId },
      select: { id: true, username: true, role: true, email: true, isActive: true, createdAt: true, passwordHash: true },
    });
    if (!user) throw new NotFoundError(`User ${userId} not found`);
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw new BadRequestError("Current password is incorrect");
    }
    assertPasswordPolicy(newPassword);
    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await this.repo.save(user);
  }

  private async findOrFail(id: number): Promise<User> {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundError(`User ${id} not found`);
    return user;
  }
}
