import { Router } from "express";
import { dockerController } from "../../container";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

const dockerRouter = Router();

const anyRole = requireRole("viewer", "operator", "admin");

dockerRouter.post("/start-container", authMiddleware, requireRole("operator", "admin"), dockerController.startContainerController);
dockerRouter.get('/get-containers', authMiddleware, anyRole, dockerController.getAllContainerController);
dockerRouter.get('/get-container/:id', authMiddleware, anyRole, dockerController.getContainerByIdController);
dockerRouter.get('/containers/:id/logs', authMiddleware, requireRole("operator", "admin"), dockerController.getContainerLogsController);

export default dockerRouter;
