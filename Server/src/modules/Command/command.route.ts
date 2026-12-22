import { Router } from 'express';
import { commandController } from '../../container';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { createExecuteLimiter } from '../../middlewares/rateLimit.middleware';
import { requireCommand, requireCommandPermission, requireRole } from '../../middlewares/role.middleware';

const router = Router();

// verify -> non-empty command -> role (operator|admin) -> permit(role, command)
router.post(
  '/execute-command',
  authMiddleware,
  createExecuteLimiter(),
  requireCommand,
  requireRole('operator', 'admin'),
  requireCommandPermission,
  commandController.runCommand
);

export default router;
