import { Request } from "express";
import { rateLimit, ipKeyGenerator, RateLimitRequestHandler } from "express-rate-limit";
import "../types/express";

const ONE_MINUTE = 60 * 1000;

/** POST /api/auth/login: 10 requests per minute per IP. */
export function createLoginLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: ONE_MINUTE,
    limit: 10,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many login attempts, try again later" },
  });
}

/** POST /api/auth/change-password: 5 attempts per minute per user (guessing the current password). */
export function createChangePasswordLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: ONE_MINUTE,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (request: Request) =>
      request.user ? `user:${request.user.userId}` : ipKeyGenerator(request.ip ?? ""),
    message: { error: "Too many password change attempts, try again later" },
  });
}

/** POST /api/ssh/execute-command: 30 requests per minute per user (must run after authMiddleware). */
export function createExecuteLimiter(): RateLimitRequestHandler {
  return rateLimit({
    windowMs: ONE_MINUTE,
    limit: 30,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    keyGenerator: (request: Request) =>
      request.user ? `user:${request.user.userId}` : ipKeyGenerator(request.ip ?? ""),
    message: { error: "Too many commands, try again later" },
  });
}
