import { Request, Response } from "express";
import { IUserService, UpdateUserInput } from "../../Interfaces/IUserService";
import { isRole } from "../../types/auth";
import { ConflictError, NotFoundError } from "../../utils/errors";

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === "string";
}

/** Admin-only user management. Responses never contain passwordHash. */
export class UserController {
  constructor(private userService: IUserService) {}

  list = async (_request: Request, response: Response): Promise<void> => {
    try {
      response.status(200).json({ users: await this.userService.listUsers() });
    } catch {
      response.status(500).json({ error: "Failed to list users" });
    }
  };

  options = async (_request: Request, response: Response): Promise<void> => {
    try {
      response.status(200).json({ users: await this.userService.listUserOptions() });
    } catch {
      response.status(500).json({ error: "Failed to list users" });
    }
  };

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
      const user = await this.userService.createUser({ username: username.trim(), password, role, email });
      response.status(201).json({ user });
    } catch (error) {
      if (error instanceof ConflictError) {
        response.status(409).json({ error: error.message });
        return;
      }
      response.status(500).json({ error: "Failed to create user" });
    }
  };

  update = async (request: Request, response: Response): Promise<void> => {
    const id = parseId(request.params.id);
    if (id === null) {
      response.status(400).json({ error: "Invalid user id" });
      return;
    }

    const { role, password, email } = request.body ?? {};
    const patch: UpdateUserInput = {};
    if (role !== undefined) {
      if (!isRole(role)) {
        response.status(400).json({ error: "role must be one of viewer, operator, admin" });
        return;
      }
      patch.role = role;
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
      patch.email = email;
    }

    try {
      response.status(200).json({ user: await this.userService.updateUser(id, patch) });
    } catch (error) {
      if (error instanceof NotFoundError) {
        response.status(404).json({ error: error.message });
        return;
      }
      response.status(500).json({ error: "Failed to update user" });
    }
  };
}
