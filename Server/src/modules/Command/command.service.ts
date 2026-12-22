import { promises as fs } from 'fs';
import { Client, ConnectConfig } from 'ssh2';
import { IHistoryService } from '../../Interfaces/IHistoryService';
import { ICommandService } from '../../Interfaces/ICommandService';
import { IServerService } from '../../Interfaces/IServerService';
import { AuthUser } from '../../types/auth';

export class CommandService implements ICommandService {
  constructor(private historyService: IHistoryService, private serverService: IServerService) {}

  async executeRemoteCommand(user: AuthUser, serverId: number, command: string): Promise<string> {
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

    const startedAt = new Date();
    const log = (output: string, exitCode: number | null) =>
      this.historyService.saveHistory({
        userId: user.userId,
        serverId: target.id,
        command,
        output,
        exitCode,
        success: exitCode === 0,
        startedAt,
        durationMs: Date.now() - startedAt.getTime(),
        truncated: false,
      });

    return new Promise((resolve, reject) => {
      const connection = new Client();

      connection.on('ready', () => {
        connection.exec(command, async (error, stream) => {
          if (error) {
            connection.end();
            await log(error.message, null);
            return reject(error);
          }

          let stdout = '';
          let stderr = '';

          stream.on('close', async (code: any, signal: any) => {
            connection.end();
            const success = code === 0;
            await log(success ? stdout : stderr, typeof code === 'number' ? code : null);

            success ? resolve(stdout.trim()) : reject(new Error(stderr || `Command failed with code ${code}`));
          }).on('data', (data: Buffer) => {
            stdout += data.toString();
          }).stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
          });
        });
      }).on('error', async (err) => {
        await log(`SSH Connection error: ${err.message}`, null);
        reject(new Error(`SSH Connection error: ${err.message}`));
      }).connect(sshConfig);
    });
  }
}
