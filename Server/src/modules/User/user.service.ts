import bcrypt from "bcryptjs";
import { Repository } from "typeorm";
import { User } from "../../Entity/User";
import { AuthUser } from "../../types/auth";
import { CreateUserInput, IUserService, PublicUser } from "../../Interfaces/IUserService";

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
}
