/** Connection parameters for one SSH session (built per request from a Server row). */
export interface SshTarget {
  host: string;
  port: number;
  username: string;
  privateKey: Buffer;
}

/** Per-run execution limits. */
export interface SshRunOptions {
  /** Whole run (connect + execute). On expiry the channel and connection are closed. */
  timeoutMs: number;
  /** Per stream (stdout, stderr). Further output is discarded and `truncated` is set. */
  maxOutputBytes: number;
}

export interface SshRunResult {
  stdout: string;
  stderr: string;
  /** null when the channel closed without reporting an exit status. */
  exitCode: number | null;
  truncated: boolean;
}

/**
 * Abstraction over ssh2 so the command service can be tested without a real server.
 * run() resolves once the remote command has finished (any exit code), rejects with
 * SshTimeoutError when opts.timeoutMs elapses, and with SshConnectionError when the
 * command could not be run at all. It always settles and always ends the connection.
 */
export interface ISshExecutor {
  run(target: SshTarget, command: string, opts: SshRunOptions): Promise<SshRunResult>;
}
