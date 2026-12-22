import { promises as fs } from 'fs';
import { Client, ConnectConfig } from 'ssh2';
import { IHistoryService } from '../../Interfaces/IHistoryService';
import { ICommandService } from '../../Interfaces/ICommandService';
import { IServerService } from '../../Interfaces/IServerService';

export class CommandService implements ICommandService {
  constructor(private historyService: IHistoryService, private serverService: IServerService) {}

  async executeRemoteCommand(serverId: number, command: string): Promise<string> {
    // Throws NotFoundError for unknown / inactive servers.
    const target = await this.serverService.getExecutionTarget(serverId);

    // The key is read per request; the error never mentions the key path.
    let privateKey: Buffer;
    try {
      privateKey = await fs.readFile(target.keyRef);
    } catch {
      throw new Error('SSH key could not be loaded');
    }

    const sshConfig: ConnectConfig = {
      host: target.host,
      port: target.port,
      username: target.sshUser,
      privateKey,
    };

    return new Promise((resolve, reject) => {
      const connection = new Client();

      connection.on('ready', () => {
        connection.exec(command, async (error, stream) => {
          if (error) {
            connection.end();
            await this.historyService.saveHistory({
              user: target.sshUser,
              host: target.host,
              command,
              output: error.message,
              timestamp: new Date(),
              success: false,
            });
            return reject(error);
          }

          let stdout = '';
          let stderr = '';

          stream.on('close', async (code: any, signal: any) => {
            connection.end();
            const success = code === 0;
            await this.historyService.saveHistory({
              user: target.sshUser,
              host: target.host,
              command,
              output: success ? stdout.trim() : stderr.trim(),
              timestamp: new Date(),
              success,
            });

            success ? resolve(stdout.trim()) : reject(new Error(stderr || `Command failed with code ${code}`));
          }).on('data', (data: Buffer) => {
            stdout += data.toString();
          }).stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
          });
        });
      }).on('error', async (err) => {
        await this.historyService.saveHistory({
          user: target.sshUser,
          host: target.host,
          command,
          output: `SSH Connection error: ${err.message}`,
          timestamp: new Date(),
          success: false,
        });
        reject(new Error(`SSH Connection error: ${err.message}`));
      }).connect(sshConfig);
    });
  }
}
