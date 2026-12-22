import { Router } from 'express';
import { historyController } from '../../container';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/role.middleware';

const historyRouter = Router();

historyRouter.get('/', authMiddleware, requireRole('viewer', 'operator', 'admin'), historyController.runHistoryService);

export default historyRouter;
