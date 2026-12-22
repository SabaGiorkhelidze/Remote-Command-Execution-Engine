import { Router } from "express";
import { ServerController } from "./server.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createServerRouter(serverController: ServerController): Router {
  const serverRouter = Router();
  serverRouter.use(authMiddleware, requireRole("admin"));
  serverRouter.get("/", serverController.list);
  serverRouter.post("/", serverController.create);
  serverRouter.patch("/:id", serverController.update);
  serverRouter.delete("/:id", serverController.remove);
  return serverRouter;
}
