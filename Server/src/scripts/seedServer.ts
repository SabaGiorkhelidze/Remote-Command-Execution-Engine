import "reflect-metadata";
import "../config/env";
import { AppDataSource } from "../config/data-source";
import { getSeedServerFromEnv } from "../config/SSHConfig";
import { Server } from "../Entity/Server";
import { ServerService } from "../modules/Servers/server.service";

/** npm run seed:server — registers the .env SSH target (SSH_HOST, ...) as a first server if absent. */
async function main(): Promise<void> {
  const input = getSeedServerFromEnv();

  await AppDataSource.initialize();
  try {
    const repo = AppDataSource.getRepository(Server);
    if (await repo.findOne({ where: { name: input.name } })) {
      console.log(`Server '${input.name}' already exists, nothing to do.`);
      return;
    }
    const created = await new ServerService(repo).create(input);
    console.log(`Created server '${created.name}' (id ${created.id}).`);
  } finally {
    await AppDataSource.destroy();
  }
}

main().catch((err: unknown) => {
  console.error("seed:server failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
