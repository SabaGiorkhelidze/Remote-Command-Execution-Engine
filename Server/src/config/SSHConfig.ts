import * as path from "path";
import { CreateServerInput } from "../Interfaces/IServerService";

/**
 * .env fallback, used ONLY by `npm run seed:server` to register a first server.
 * At runtime every SSH target comes from the Server table.
 */
export function getSeedServerFromEnv(): CreateServerInput {
  const { SSH_HOST, SSH_PORT, SSH_USER, SSH_PRIVATE_KEY, SEED_SERVER_NAME } = process.env;
  if (!SSH_HOST || !SSH_USER || !SSH_PRIVATE_KEY) {
    throw new Error("SSH_HOST, SSH_USER and SSH_PRIVATE_KEY must be set");
  }
  return {
    name: SEED_SERVER_NAME || SSH_HOST,
    host: SSH_HOST,
    port: Number(SSH_PORT) || 22,
    sshUser: SSH_USER,
    keyRef: path.resolve(SSH_PRIVATE_KEY),
  };
}
