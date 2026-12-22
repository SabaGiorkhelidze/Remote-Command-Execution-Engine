import { Request, Response } from "express";
import "../../types/express";
import { IUserService } from "../../Interfaces/IUserService";
import { generateToken } from "../../middlewares/token.middleware";
import { BadRequestError, NotFoundError } from "../../utils/errors";
import { logger } from "../../utils/logger";

export class AuthController {
  constructor(private userService: IUserService) {}

  login = async (request: Request, response: Response): Promise<void> => {
    const { username, password } = request.body ?? {};

    if (typeof username !== "string" || !username || typeof password !== "string" || !password) {
      logger.authRejected(request, 400, "missing username or password");
      response.status(400).json({ error: "username and password are required" });
      return;
    }

    try {
      // null for a wrong password, an unknown user AND a deactivated user (same 401, no enumeration).
      const user = await this.userService.authenticate(username, password);
      if (!user) {
        logger.authRejected(request, 401, "invalid credentials");
        response.status(401).json({ error: "Invalid username or password" });
        return;
      }
      response.status(200).json({ token: generateToken(user.userId, user.username, user.role) });
    } catch (error) {
      logger.error("auth.login_failed", { error: error instanceof Error ? error.message : String(error) });
      response.status(500).json({ error: "Login failed" });
    }
  };

  /** GET /api/auth/me: the current identity as loaded by the auth middleware (role from the DB). */
  me = (request: Request, response: Response): void => {
    const { userId, username, role } = request.user!;
    response.status(200).json({ user: { id: userId, username, role } });
  };

  /**
   * POST /api/auth/change-password { currentPassword, newPassword }.
   * A wrong current password is 400, not 401: the session itself is valid.
   */
  changePassword = async (request: Request, response: Response): Promise<void> => {
    const { currentPassword, newPassword } = request.body ?? {};
    if (typeof currentPassword !== "string" || !currentPassword || typeof newPassword !== "string" || !newPassword) {
      response.status(400).json({ error: "currentPassword and newPassword are required" });
      return;
    }
    const userId = request.user!.userId;

    try {
      await this.userService.changePassword(userId, currentPassword, newPassword);
      logger.info("auth.password_changed", { userId });
      response.status(200).json({ ok: true });
    } catch (error) {
      if (error instanceof BadRequestError) {
        logger.warn("auth.password_change_rejected", { userId, reason: error.message });
        response.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof NotFoundError) {
        response.status(404).json({ error: error.message });
        return;
      }
      logger.error("auth.password_change_failed", { userId, error: error instanceof Error ? error.message : String(error) });
      response.status(500).json({ error: "Failed to change password" });
    }
  };
}
