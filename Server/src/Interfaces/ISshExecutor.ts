/** Connection parameters for one SSH session (built per request from a Server row). */
export interface SshTarget {
  host: string;
  port: number;
  username: string;
  privateKey: Buffer;
}

/** Per-run execution limits. */
export interface SshRunOptions {}

export interface SshRunResult {
  stdout: string;
  stderr: string;
  /** null when the channel closed without reporting an exit status. */
  exitCode: number | null;
}

/**
 * Abstraction over ssh2 so the command service can be tested without a real server.
 * run() resolves once the remote command has finished (any exit code) and rejects
 * with SshConnectionError when the command could not be run at all.
 */
export interface ISshExecutor {
  run(target: SshTarget, command: string, opts: SshRunOptions): Promise<SshRunResult>;
}
