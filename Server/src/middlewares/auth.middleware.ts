import { Request, Response, NextFunction, RequestHandler } from "express";
import jwt from "jsonwebtoken";
import "../types/express";
import { getJwtSecret } from "../config/env";
import { IIdentityLookup } from "../Interfaces/IUserService";
import { AuthUser, isRole } from "../types/auth";
import { logger } from "../utils/logger";

function toAuthUser(payload: string | jwt.JwtPayload): AuthUser | null {
  if (typeof payload === "string") return null;
  const { userId, username, role } = payload;
  if (typeof userId !== "number" || typeof username !== "string" || !isRole(role)) {
    return null;
  }
  return { userId, username, role };
}

/**
 * verify(token) + identity check:
 * 400 when the header is missing or malformed;
 * 401 when the token is invalid, expired, signed with another algorithm,
 *     or its user no longer exists or has been deactivated.
 * req.user carries the role FROM THE DATABASE, so a role change applies on the next request.
 */
export function createAuthMiddleware(identities: IIdentityLookup): RequestHandler {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ") || !authHeader.slice(7).trim()) {
      logger.authRejected(request, 400, authHeader ? "malformed authorization header" : "missing authorization header");
      response.status(400).json({ error: "Missing or malformed Authorization header" });
      return;
    }

    const token = authHeader.slice(7).trim();

    let claims: AuthUser | null = null;
    let reason = "invalid token payload";
    try {
      claims = toAuthUser(jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] }));
    } catch (err) {
      reason = err instanceof jwt.TokenExpiredError ? "token expired" : "invalid token";
    }

    if (!claims) {
      logger.authRejected(request, 401, reason);
      response.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    let identity: AuthUser | null;
    try {
      identity = await identities.findActiveIdentity(claims.userId);
    } catch (error) {
      logger.error("auth.identity_lookup_failed", {
        userId: claims.userId,
        error: error instanceof Error ? error.message : String(error),
      });
      response.status(500).json({ error: "Authentication failed" });
      return;
    }

    if (!identity) {
      logger.authRejected(request, 401, "user inactive or missing", claims.userId);
      response.status(401).json({ error: "Invalid or expired token" });
      return;
    }

    request.user = identity;
    next();
  };
}
