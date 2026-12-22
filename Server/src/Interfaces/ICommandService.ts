import { AuthUser } from "../types/auth";

export interface ICommandService {
  executeRemoteCommand(user: AuthUser, serverId: number, command: string): Promise<string>;
}
