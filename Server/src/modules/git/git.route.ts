import { Router } from "express";
import { gitController } from "../../container";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

const gitRouter = Router();

gitRouter.get('/gitRepos', authMiddleware, requireRole('viewer', 'operator', 'admin'), gitController.runGitService);

export default gitRouter;
