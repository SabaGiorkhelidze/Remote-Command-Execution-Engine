import { Router } from "express";
import { GitController } from "./git.controller";
import { authMiddleware } from "../../middlewares/auth.middleware";
import { requireRole } from "../../middlewares/role.middleware";

export function createGitRouter(gitController: GitController): Router {
  const gitRouter = Router();
  gitRouter.get('/gitRepos', authMiddleware, requireRole('viewer', 'operator', 'admin'), gitController.runGitService);
  return gitRouter;
}
