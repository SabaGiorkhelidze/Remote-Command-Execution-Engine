import { Router } from "express";
import { AuthController } from "./auth.controller";
import { createLoginLimiter } from "../../middlewares/rateLimit.middleware";

export function createAuthRouter(authController: AuthController): Router {
  const authRouter = Router();
  authRouter.post("/login", createLoginLimiter(), authController.login);
  return authRouter;
}
