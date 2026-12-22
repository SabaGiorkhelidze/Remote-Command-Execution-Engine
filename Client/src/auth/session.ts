import type { Role } from "../api/types";

export interface Session {
  token: string;
  userId: number;
  username: string;
  role: Role;
  /** Expiry, seconds since epoch (JWT `exp`). */
  exp: number;
}

const ROLES: Role[] = ["viewer", "operator", "admin"];

/**
 * Reads the JWT payload for display (username, role) and for the expiry timer.
 * The signature is NOT checked here: the API verifies every request.
 */
export function decodeSession(token: string): Session | null {
  try {
    const payload = token.split(".")[1];
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
    const claims = JSON.parse(json) as { userId?: unknown; username?: unknown; role?: unknown; exp?: unknown };
    if (
      typeof claims.userId !== "number" ||
      typeof claims.username !== "string" ||
      !ROLES.includes(claims.role as Role) ||
      typeof claims.exp !== "number"
    ) {
      return null;
    }
    return { token, userId: claims.userId, username: claims.username, role: claims.role as Role, exp: claims.exp };
  } catch {
    return null;
  }
}

export function isExpired(session: Session): boolean {
  return session.exp * 1000 <= Date.now();
}
