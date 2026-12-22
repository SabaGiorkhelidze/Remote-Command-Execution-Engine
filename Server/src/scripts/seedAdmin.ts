import "reflect-metadata";
import "../config/env";
import { AppDataSource } from "../config/data-source";
import { User } from "../Entity/User";
import { UserService } from "../modules/User/user.service";

/** npm run seed:admin — creates the admin user from ADMIN_USERNAME / ADMIN_PASSWORD if absent. */
async function main(): Promise<void> {
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    throw new Error("ADMIN_USERNAME and ADMIN_PASSWORD must be set");
  }

  await AppDataSource.initialize();
  try {
    const users = new UserService(AppDataSource.getRepository(User));
    if (await users.findByUsername(username)) {
      console.log(`Admin user '${username}' already exists, nothing to do.`);
      return;
    }
    const created = await users.createUser({ username, password, role: "admin" });
    console.log(`Created admin user '${created.username}' (id ${created.id}).`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((err: unknown) => {
  console.error("seed:admin failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
