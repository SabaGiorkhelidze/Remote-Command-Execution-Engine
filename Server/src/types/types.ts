export interface SSHInput {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  command: string;
}

/** One row of Command_Execution_LOGS, as written by saveHistory. */
export type ExecutionRecord = {
  userId: number;
  serverId: number;
  command: string;
  /** I3: stdout on success, stderr or error text on failure. */
  output: string;
  /** null when there was no exit code (connection error, timeout). */
  exitCode: number | null;
  success: boolean;
  /** UTC instant just before connecting. */
  startedAt: Date;
  durationMs: number;
  truncated: boolean;
};