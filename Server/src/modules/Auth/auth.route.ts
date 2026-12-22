import { Router } from "express";
import { authController } from "../../container";
import { createLoginLimiter } from "../../middlewares/rateLimit.middleware";

const authRouter = Router();

authRouter.post("/login", createLoginLimiter(), authController.login);

export default authRouter;
