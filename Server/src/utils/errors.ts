/** Domain errors mapped to HTTP status codes by the controllers. */

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConflictError";
  }
}

/** The SSH session could not be established or the command could not be started. */
export class SshConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SshConnectionError";
  }
}

/** The command did not finish within COMMAND_TIMEOUT_MS. */
export class SshTimeoutError extends Error {
  constructor(public readonly timeoutMs: number) {
    super(`timeout after ${timeoutMs}ms`);
    this.name = "SshTimeoutError";
  }
}

/** The log row could not be written; the command output must not be returned (fail-closed). */
export class AuditLogError extends Error {
  constructor() {
    super("Audit log write failed");
    this.name = "AuditLogError";
  }
}

/** The request is well-formed but breaks a rule (password policy, self-demotion, ...): 400. */
export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}
