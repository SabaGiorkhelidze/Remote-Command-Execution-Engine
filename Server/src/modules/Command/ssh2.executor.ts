import { Client, ClientChannel } from 'ssh2';
import { ISshExecutor, SshRunOptions, SshRunResult, SshTarget } from '../../Interfaces/ISshExecutor';
import { BoundedBuffer } from '../../utils/boundedBuffer';
import { SshConnectionError, SshTimeoutError } from '../../utils/errors';

/** Real ISshExecutor backed by ssh2. One connection per run; always closed on every path. */
export class Ssh2Executor implements ISshExecutor {
  constructor(private createClient: () => Client = () => new Client()) {}

  run(target: SshTarget, command: string, opts: SshRunOptions): Promise<SshRunResult> {
    return new Promise((resolve, reject) => {
      const connection = this.createClient();
      let channel: ClientChannel | undefined;
      let settled = false;

      // Settles the promise exactly once, clears the timer and always ends the connection.
      const finish = (settle: () => void): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          connection.end();
        } catch {
          // already closed
        }
        settle();
      };
      const fail = (message: string) => finish(() => reject(new SshConnectionError(message)));

      const timer = setTimeout(() => {
        try {
          channel?.close();
        } catch {
          // channel already closed
        }
        finish(() => reject(new SshTimeoutError(opts.timeoutMs)));
      }, opts.timeoutMs);

      connection.on('ready', () => {
        connection.exec(command, (error, stream) => {
          if (error) return fail(error.message);
          if (settled) {
            stream.close();
            return;
          }
          channel = stream;

          const stdout = new BoundedBuffer(opts.maxOutputBytes);
          const stderr = new BoundedBuffer(opts.maxOutputBytes);
          let exitCode: number | null = null;

          stream.on('exit', (code: unknown) => {
            if (typeof code === 'number') exitCode = code;
          });
          // Keep consuming after the limit so the command runs to completion.
          stream.on('data', (data: Buffer) => stdout.push(data));
          stream.stderr.on('data', (data: Buffer) => stderr.push(data));
          stream.on('close', (code: unknown) => {
            if (exitCode === null && typeof code === 'number') exitCode = code;
            finish(() =>
              resolve({
                stdout: stdout.toString(),
                stderr: stderr.toString(),
                exitCode,
                truncated: stdout.truncated || stderr.truncated,
              })
            );
          });
        });
      });
      // Listeners stay attached after settling so late events are swallowed instead of thrown.
      connection.on('error', (err: Error) => fail(err.message));
      connection.on('close', () => fail('Connection closed before the command completed'));

      try {
        connection.connect({
          host: target.host,
          port: target.port,
          username: target.username,
          privateKey: target.privateKey,
          readyTimeout: opts.timeoutMs,
        });
      } catch (err) {
        fail(err instanceof Error ? err.message : String(err));
      }
    });
  }
}
