import bcrypt from "bcryptjs";
import { Repository } from "typeorm";
import { User } from "../../Entity/User";
import { AuthUser } from "../../types/auth";
import { CreateUserInput, IUserService, PublicUser, UpdateUserInput } from "../../Interfaces/IUserService";
import { ConflictError, NotFoundError } from "../../utils/errors";

const BCRYPT_ROUNDS = 10;
// Compared against when the username does not exist, so both paths cost one bcrypt compare.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_ROUNDS);

export function toPublicUser(user: User): PublicUser {
  return { id: user.id, username: user.username, email: user.email ?? null, role: user.role };
}

export class UserService implements IUserService {
  constructor(private repo: Repository<User>) {}

  async authenticate(username: string, password: string): Promise<AuthUser | null> {
    const user = await this.repo.findOne({
      where: { username },
      select: { id: true, username: true, role: true, passwordHash: true },
    });

    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) return null;

    return { userId: user.id, username: user.username, role: user.role };
  }

  async findByUsername(username: string): Promise<PublicUser | null> {
    const user = await this.repo.findOne({ where: { username } });
    return user ? toPublicUser(user) : null;
  }

  async createUser(input: CreateUserInput): Promise<PublicUser> {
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
      })
    );
    return toPublicUser(saved);
  }

  async listUsers(): Promise<PublicUser[]> {
    const users = await this.repo.find({ order: { id: "ASC" } });
    return users.map(toPublicUser);
  }

  async listUserOptions(): Promise<{ id: number; username: string }[]> {
    const users = await this.repo.find({ order: { username: "ASC" } });
    return users.map((u) => ({ id: u.id, username: u.username }));
  }

  async updateUser(id: number, input: UpdateUserInput): Promise<PublicUser> {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundError(`User ${id} not found`);

    if (input.role !== undefined) user.role = input.role;
    if (input.email !== undefined) user.email = input.email;
    if (input.password !== undefined) {
      user.passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    }
    return toPublicUser(await this.repo.save(user));
  }
}
