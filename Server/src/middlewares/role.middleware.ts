import { Request, Response, NextFunction, RequestHandler } from "express";
import "../types/express";
import { Role } from "../types/auth";
import { canExecuteCommand } from "../utils/commandPolicy";
import { logger } from "../utils/logger";

/** 403 unless the authenticated user's role is one of `roles`. Must run after the auth middleware. */
export const requireRole = (...roles: Role[]): RequestHandler => {
  return (request: Request, response: Response, next: NextFunction): void => {
    const role = request.user?.role;
    if (!role || !roles.includes(role)) {
      logger.authRejected(request, 403, `role '${role ?? "none"}' not in [${roles.join(", ")}]`);
      response.status(403).json({ error: "Forbidden: insufficient role" });
      return;
    }
    next();
  };
};

/** 400 when `command` is missing or blank. */
export const requireCommand = (request: Request, response: Response, next: NextFunction): void => {
  const command = request.body?.command;
  if (typeof command !== "string" || command.trim() === "") {
    response.status(400).json({ error: "Command is required" });
    return;
  }
  next();
};

/** 403 when the user's role may not run this particular command (operator allow-list). */
export const requireCommandPermission = (request: Request, response: Response, next: NextFunction): void => {
  const role = request.user?.role;
  const command: string = request.body.command;
  if (!role || !canExecuteCommand(role, command)) {
    logger.authRejected(request, 403, `command not permitted for role '${role ?? "none"}'`);
    response.status(403).json({ error: "Forbidden: command not permitted for your role" });
    return;
  }
  next();
};
