import { Router } from "express";
import { authController } from "../../container";

const authRouter = Router();

authRouter.post("/login", authController.login);

export default authRouter;
