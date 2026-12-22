import { AuthUser } from "../types/auth";
import { ExecutionResult } from "../types/types";

export interface ICommandService {
  /**
   * Runs `command` on server `serverId` on behalf of `user` and writes exactly one
   * log row before returning. Throws NotFoundError for an unknown/inactive server.
   */
  executeRemoteCommand(user: AuthUser, serverId: number, command: string): Promise<ExecutionResult>;
}
