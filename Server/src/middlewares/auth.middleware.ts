import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import "../types/express";
import { getJwtSecret } from "../config/env";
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
 * verify(token): 400 when the header is missing or malformed,
 * 401 when the token is invalid, expired, or signed with another algorithm.
 */
export const authMiddleware = (request: Request, response: Response, next: NextFunction): void => {
  const authHeader = request.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ") || !authHeader.slice(7).trim()) {
    logger.authRejected(request, 400, authHeader ? "malformed authorization header" : "missing authorization header");
    response.status(400).json({ error: "Missing or malformed Authorization header" });
    return;
  }

  const token = authHeader.slice(7).trim();

  let user: AuthUser | null = null;
  let reason = "invalid token payload";
  try {
    user = toAuthUser(jwt.verify(token, getJwtSecret(), { algorithms: ["HS256"] }));
  } catch (err) {
    reason = err instanceof jwt.TokenExpiredError ? "token expired" : "invalid token";
  }

  if (!user) {
    logger.authRejected(request, 401, reason);
    response.status(401).json({ error: "Invalid or expired token" });
    return;
  }

  request.user = user;
  next();
};
