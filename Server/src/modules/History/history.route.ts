import { RequestHandler, Router } from 'express';
import { HistoryController } from './history.controller';
import { requireRole } from '../../middlewares/role.middleware';

export function createHistoryRouter(historyController: HistoryController, authMiddleware: RequestHandler): Router {
  const historyRouter = Router();
  historyRouter.get('/', authMiddleware, requireRole('viewer', 'operator', 'admin'), historyController.runHistoryService);
  return historyRouter;
}
