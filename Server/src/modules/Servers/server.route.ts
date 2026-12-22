import { Router } from "express";
import { ServerController } from "./server.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createServerRouter(serverController: ServerController): Router {
  const serverRouter = Router();
  // Read-only picker for every role (id, name, host of active servers; never keyRef).
  serverRouter.get("/active", authMiddleware, requireRole("viewer", "operator", "admin"), serverController.activeOptions);

  serverRouter.use(authMiddleware, requireRole("admin"));
  serverRouter.get("/", serverController.list);
  serverRouter.post("/", serverController.create);
  serverRouter.patch("/:id", serverController.update);
  serverRouter.delete("/:id", serverController.remove);
  return serverRouter;
}
