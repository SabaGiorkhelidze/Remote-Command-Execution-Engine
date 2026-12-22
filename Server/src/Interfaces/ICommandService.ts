export interface ICommandService {
  executeRemoteCommand(serverId: number, command: string): Promise<string>;
}
