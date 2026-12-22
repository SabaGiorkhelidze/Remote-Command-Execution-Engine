import { Router } from 'express';
import { HistoryController } from './history.controller';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/role.middleware';

export function createHistoryRouter(historyController: HistoryController): Router {
  const historyRouter = Router();
  historyRouter.get('/', authMiddleware, requireRole('viewer', 'operator', 'admin'), historyController.runHistoryService);
  return historyRouter;
}
