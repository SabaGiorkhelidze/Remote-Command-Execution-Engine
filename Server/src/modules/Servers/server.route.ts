import { Router } from "express";
import { serverController } from "../../container";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

const serverRouter = Router();

serverRouter.use(authMiddleware, requireRole("admin"));
serverRouter.get("/", serverController.list);
serverRouter.post("/", serverController.create);
serverRouter.patch("/:id", serverController.update);
serverRouter.delete("/:id", serverController.remove);

export default serverRouter;
