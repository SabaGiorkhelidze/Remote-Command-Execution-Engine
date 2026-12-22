import { promises as fs } from 'fs';
import { performance } from 'perf_hooks';
import { IHistoryService } from '../../Interfaces/IHistoryService';
import { ICommandService } from '../../Interfaces/ICommandService';
import { ExecutionTarget, IServerService } from '../../Interfaces/IServerService';
import { ISshExecutor, SshRunOptions } from '../../Interfaces/ISshExecutor';
import { AuthUser } from '../../types/auth';
import { ExecutionResult } from '../../types/types';
import { AuditLogError, SshConnectionError, SshTimeoutError } from '../../utils/errors';

const KEY_LOAD_ERROR = 'SSH key could not be loaded';

function describeFailure(error: unknown): string {
  if (error instanceof SshTimeoutError) return `timeout after ${error.timeoutMs}ms`;
  if (error instanceof SshConnectionError) return `SSH connection error: ${error.message}`;
  return error instanceof Error ? error.message : String(error);
}

export class CommandService implements ICommandService {
  constructor(
    private historyService: IHistoryService,
    private serverService: IServerService,
    private sshExecutor: ISshExecutor,
    private runOptions: SshRunOptions
  ) {}

  async executeRemoteCommand(user: AuthUser, serverId: number, command: string): Promise<ExecutionResult> {
    // Unknown / inactive server -> NotFoundError (404). No log row: serverId has no FK target.
    const target = await this.serverService.getExecutionTarget(serverId);

    const { startedAt, result } = await this.attempt(target, command);

    const success = result.exitCode === 0;
    try {
      await this.historyService.saveHistory({
        userId: user.userId,
        serverId: target.id,
        command,
        // I3: stdout on success, stderr or error text on failure.
        output: success ? result.stdout : CommandService.failureOutput(result),
        exitCode: result.exitCode,
        success,
        startedAt,
        durationMs: result.durationMs,
        truncated: result.truncated,
      });
    } catch {
      // Fail closed (I1): without a log row the output must not be returned.
      throw new AuditLogError();
    }

    return result;
  }

  /** Runs the command; never throws. Timeouts and connection errors become results with exitCode null. */
  private async attempt(target: ExecutionTarget, command: string): Promise<{ startedAt: Date; result: ExecutionResult }> {
    let privateKey: Buffer;
    try {
      privateKey = await fs.readFile(target.keyRef);
    } catch {
      // Never include the key path (keyRef) in output, logs or responses (I5).
      return { startedAt: new Date(), result: CommandService.failed(KEY_LOAD_ERROR, 0) };
    }

    // durationMs: from just before connecting until the result is known.
    const startedAt = new Date();
    const t0 = performance.now();
    const elapsed = () => Math.round(performance.now() - t0);
    try {
      const run = await this.sshExecutor.run(
        { host: target.host, port: target.port, username: target.sshUser, privateKey },
        command,
        this.runOptions
      );
      return { startedAt, result: { ...run, durationMs: elapsed() } };
    } catch (error) {
      return { startedAt, result: CommandService.failed(describeFailure(error), elapsed()) };
    }
  }

  private static failed(message: string, durationMs: number): ExecutionResult {
    return { stdout: '', stderr: message, exitCode: null, durationMs, truncated: false, error: message };
  }

  private static failureOutput(result: ExecutionResult): string {
    if (result.error) return result.error;
    return result.stderr || `Command failed with exit code ${result.exitCode}`;
  }
}
