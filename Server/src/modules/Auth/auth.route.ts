import { RequestHandler, Router } from "express";
import { AuthController } from "./auth.controller";
import { createChangePasswordLimiter, createLoginLimiter } from "../../middlewares/rateLimit.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createAuthRouter(authController: AuthController, authMiddleware: RequestHandler): Router {
  const authRouter = Router();
  const anyRole = requireRole("viewer", "operator", "admin");
  authRouter.post("/login", createLoginLimiter(), authController.login);
  // Every logged-in user: current identity (role from the DB) and self-service password change.
  authRouter.get("/me", authMiddleware, anyRole, authController.me);
  authRouter.post("/change-password", authMiddleware, anyRole, createChangePasswordLimiter(), authController.changePassword);
  return authRouter;
}
