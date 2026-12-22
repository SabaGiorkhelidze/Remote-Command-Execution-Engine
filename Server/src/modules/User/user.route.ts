import { Router } from "express";
import { userController } from "../../container";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

const userRouter = Router();

userRouter.use(authMiddleware, requireRole("admin"));
userRouter.get("/", userController.list);
userRouter.post("/", userController.create);
userRouter.patch("/:id", userController.update);

export default userRouter;
