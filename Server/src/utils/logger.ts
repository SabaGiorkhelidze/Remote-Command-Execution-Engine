import { Request } from "express";

type Level = "info" | "warn" | "error";
type Meta = Record<string, unknown>;

/**
 * Minimal structured (JSON line) logger. Callers must never pass secrets:
 * no tokens, JWT_SECRET, private keys or key paths (I5).
 */
function write(level: Level, message: string, meta: Meta = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, message, ...meta });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (message: string, meta?: Meta) => write("info", message, meta),
  warn: (message: string, meta?: Meta) => write("warn", message, meta),
  error: (message: string, meta?: Meta) => write("error", message, meta),

  /** A rejected authentication / authorisation attempt (400/401/403). Never logs the token. */
  authRejected(request: Request, status: 400 | 401 | 403, reason: string, userId?: number): void {
    write("warn", "auth.rejected", {
      status,
      reason,
      ip: request.ip,
      method: request.method,
      route: request.originalUrl.split("?")[0],
      userId: userId ?? request.user?.userId,
    });
  },
};
