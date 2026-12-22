import { Request, Response } from "express";
import "../../types/express";
import { IUserService, UpdateUserInput, UserListQuery } from "../../Interfaces/IUserService";
import { isRole } from "../../types/auth";
import { BadRequestError, ConflictError, NotFoundError } from "../../utils/errors";
import { logger } from "../../utils/logger";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

/** "" and whitespace become null, so an empty form field clears the email. */
function normalizeEmail(value: string | null | undefined): string | null | undefined {
  if (typeof value !== "string") return value;
  return value.trim() || null;
}

function parsePositiveInt(value: unknown, fallback: number): number | null {
  if (value === undefined || value === "") return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 ? n : null;
}

/** Maps the service's domain errors to responses; never echoes passwords. */
function sendError(response: Response, error: unknown, fallback: string): void {
  if (error instanceof BadRequestError) {
    response.status(400).json({ error: error.message });
  } else if (error instanceof NotFoundError) {
    response.status(404).json({ error: error.message });
  } else if (error instanceof ConflictError) {
    response.status(409).json({ error: error.message });
  } else {
    logger.error("users.request_failed", { error: error instanceof Error ? error.message : String(error) });
    response.status(500).json({ error: fallback });
  }
}

/** User management (admin only, except `options`). Responses never contain passwordHash. */
export class UserController {
  constructor(private userService: IUserService) {}

  /** GET /api/users?page=&limit=&role=&isActive= */
  list = async (request: Request, response: Response): Promise<void> => {
    const page = parsePositiveInt(request.query.page, 1);
    const limit = parsePositiveInt(request.query.limit, DEFAULT_LIMIT);
    if (page === null || limit === null || limit > MAX_LIMIT) {
      response.status(400).json({ error: `page must be >= 1 and limit between 1 and ${MAX_LIMIT}` });
      return;
    }
    const query: UserListQuery = { page, limit };

    const { role, isActive } = request.query;
    if (role !== undefined && role !== "") {
      if (!isRole(role)) {
        response.status(400).json({ error: "role must be one of viewer, operator, admin" });
        return;
      }
      query.role = role;
    }
    if (isActive !== undefined && isActive !== "") {
      if (isActive !== "true" && isActive !== "false") {
        response.status(400).json({ error: "isActive must be true or false" });
        return;
      }
      query.isActive = isActive === "true";
    }

    try {
      const result = await this.userService.listUsers(query);
      response.status(200).json({ users: result.items, page: result.page, limit: result.limit, total: result.total });
    } catch (error) {
      sendError(response, error, "Failed to list users");
    }
  };

  options = async (_request: Request, response: Response): Promise<void> => {
    try {
      response.status(200).json({ users: await this.userService.listUserOptions() });
    } catch (error) {
      sendError(response, error, "Failed to list users");
    }
  };

  /** POST /api/users { username, email?, password, role? } */
  create = async (request: Request, response: Response): Promise<void> => {
    const { username, password, role, email } = request.body ?? {};
    if (typeof username !== "string" || !username.trim() || typeof password !== "string" || !password) {
      response.status(400).json({ error: "username and password are required" });
      return;
    }
    if (role !== undefined && !isRole(role)) {
      response.status(400).json({ error: "role must be one of viewer, operator, admin" });
      return;
    }
    if (!isOptionalString(email)) {
      response.status(400).json({ error: "email must be a string" });
      return;
    }

    try {
      const user = await this.userService.createUser({
        username: username.trim(),
        password,
        role,
        email: normalizeEmail(email),
      });
      logger.info("admin.user_created", { adminId: request.user!.userId, targetUserId: user.id, role: user.role });
      response.status(201).json({ user });
    } catch (error) {
      sendError(response, error, "Failed to create user");
    }
  };

  /** PATCH /api/users/:id { email?, role?, isActive?, password? (legacy) } */
  update = async (request: Request, response: Response): Promise<void> => {
    const id = parseId(request.params.id);
    if (id === null) {
      response.status(400).json({ error: "Invalid user id" });
      return;
    }

    const { role, password, email, isActive } = request.body ?? {};
    const patch: UpdateUserInput = {};
    if (role !== undefined) {
      if (!isRole(role)) {
        response.status(400).json({ error: "role must be one of viewer, operator, admin" });
        return;
      }
      patch.role = role;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") {
        response.status(400).json({ error: "isActive must be a boolean" });
        return;
      }
      patch.isActive = isActive;
    }
    if (password !== undefined) {
      if (typeof password !== "string" || !password) {
        response.status(400).json({ error: "password must be a non-empty string" });
        return;
      }
      patch.password = password;
    }
    if (email !== undefined) {
      if (!isOptionalString(email)) {
        response.status(400).json({ error: "email must be a string" });
        return;
      }
      patch.email = normalizeEmail(email);
    }

    const adminId = request.user!.userId;
    try {
      const { user, previous } = await this.userService.updateUser(adminId, id, patch);
      if (previous.role !== user.role) {
        logger.info("admin.user_role_changed", { adminId, targetUserId: id, from: previous.role, to: user.role });
      }
      if (previous.isActive !== user.isActive) {
        logger.info(user.isActive ? "admin.user_activated" : "admin.user_deactivated", { adminId, targetUserId: id });
      }
      if (patch.password !== undefined) {
        logger.info("admin.user_password_reset", { adminId, targetUserId: id });
      }
      response.status(200).json({ user });
    } catch (error) {
      sendError(response, error, "Failed to update user");
    }
  };

  /** POST /api/users/:id/reset-password { newPassword } */
  resetPassword = async (request: Request, response: Response): Promise<void> => {
    const id = parseId(request.params.id);
    if (id === null) {
      response.status(400).json({ error: "Invalid user id" });
      return;
    }
    const { newPassword } = request.body ?? {};
    if (typeof newPassword !== "string" || !newPassword) {
      response.status(400).json({ error: "newPassword is required" });
      return;
    }

    try {
      const user = await this.userService.resetPassword(id, newPassword);
      logger.info("admin.user_password_reset", { adminId: request.user!.userId, targetUserId: id });
      response.status(200).json({ user });
    } catch (error) {
      sendError(response, error, "Failed to reset password");
    }
  };
}
