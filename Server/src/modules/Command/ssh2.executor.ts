import { Client } from 'ssh2';
import { ISshExecutor, SshRunOptions, SshRunResult, SshTarget } from '../../Interfaces/ISshExecutor';
import { SshConnectionError } from '../../utils/errors';

/** Real ISshExecutor backed by ssh2. One connection per run; always closed. */
export class Ssh2Executor implements ISshExecutor {
  constructor(private createClient: () => Client = () => new Client()) {}

  run(target: SshTarget, command: string, _opts: SshRunOptions): Promise<SshRunResult> {
    return new Promise((resolve, reject) => {
      const connection = this.createClient();
      let settled = false;

      // Settles the promise exactly once and always ends the connection.
      const finish = (settle: () => void): void => {
        if (settled) return;
        settled = true;
        try {
          connection.end();
        } catch {
          // already closed
        }
        settle();
      };
      const fail = (message: string) => finish(() => reject(new SshConnectionError(message)));

      connection.on('ready', () => {
        connection.exec(command, (error, stream) => {
          if (error) return fail(error.message);

          let stdout = '';
          let stderr = '';
          let exitCode: number | null = null;

          stream.on('exit', (code: unknown) => {
            if (typeof code === 'number') exitCode = code;
          });
          stream.on('data', (data: Buffer) => {
            stdout += data.toString();
          });
          stream.stderr.on('data', (data: Buffer) => {
            stderr += data.toString();
          });
          stream.on('close', (code: unknown) => {
            if (exitCode === null && typeof code === 'number') exitCode = code;
            finish(() => resolve({ stdout, stderr, exitCode }));
          });
        });
      });
      connection.on('error', (err: Error) => fail(err.message));
      connection.on('close', () => fail('Connection closed before the command completed'));

      try {
        connection.connect({
          host: target.host,
          port: target.port,
          username: target.username,
          privateKey: target.privateKey,
        });
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    });
  }
}
