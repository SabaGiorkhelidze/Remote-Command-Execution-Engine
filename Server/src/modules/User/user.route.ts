import { Router } from "express";
import { UserController } from "./user.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createUserRouter(userController: UserController): Router {
  const userRouter = Router();
  userRouter.use(authMiddleware, requireRole("admin"));
  userRouter.get("/", userController.list);
  userRouter.post("/", userController.create);
  userRouter.patch("/:id", userController.update);
  return userRouter;
}
