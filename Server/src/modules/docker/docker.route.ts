import { Router } from "express";
import { DockerController } from "./docker.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createDockerRouter(dockerController: DockerController): Router {
  const dockerRouter = Router();
  const anyRole = requireRole("viewer", "operator", "admin");
  const operatorOrAdmin = requireRole("operator", "admin");

  dockerRouter.post("/start-container", authMiddleware, operatorOrAdmin, dockerController.startContainerController);
  dockerRouter.get('/get-containers', authMiddleware, anyRole, dockerController.getAllContainerController);
  dockerRouter.get('/get-container/:id', authMiddleware, anyRole, dockerController.getContainerByIdController);
  dockerRouter.get('/containers/:id/logs', authMiddleware, operatorOrAdmin, dockerController.getContainerLogsController);
  return dockerRouter;
}
