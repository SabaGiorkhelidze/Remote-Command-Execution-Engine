import { RequestHandler, Router } from "express";
import { GitController } from "./git.controller";
import { requireRole } from "../../middlewares/role.middleware";

export function createGitRouter(gitController: GitController, authMiddleware: RequestHandler): Router {
  const gitRouter = Router();
  gitRouter.get('/gitRepos', authMiddleware, requireRole('viewer', 'operator', 'admin'), gitController.runGitService);
  return gitRouter;
}
