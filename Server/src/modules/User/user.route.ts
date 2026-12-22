import { Router } from "express";
import { UserController } from "./user.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createUserRouter(userController: UserController): Router {
  const userRouter = Router();
  // Read-only picker for every role ({ id, username } only; history rows already show usernames).
  userRouter.get("/options", authMiddleware, requireRole("viewer", "operator", "admin"), userController.options);

  userRouter.use(authMiddleware, requireRole("admin"));
  userRouter.get("/", userController.list);
  userRouter.post("/", userController.create);
  userRouter.patch("/:id", userController.update);
  return userRouter;
}
