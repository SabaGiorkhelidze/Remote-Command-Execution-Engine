import { RequestHandler, Router } from "express";
import { UserController } from "./user.controller";
import { requireRole } from "../../middlewares/role.middleware";

export function createUserRouter(userController: UserController, authMiddleware: RequestHandler): Router {
  const userRouter = Router();
  // Read-only picker for every role ({ id, username } only; history rows already show usernames).
  userRouter.get("/options", authMiddleware, requireRole("viewer", "operator", "admin"), userController.options);

  // User management: admin only.
  userRouter.use(authMiddleware, requireRole("admin"));
  userRouter.get("/", userController.list);
  userRouter.post("/", userController.create);
  userRouter.patch("/:id", userController.update);
  userRouter.post("/:id/reset-password", userController.resetPassword);
  return userRouter;
}
