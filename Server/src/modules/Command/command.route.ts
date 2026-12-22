import { Router } from 'express';
import { CommandController } from './command.controller';
import { authMiddleware } from '../../middlewares/auth.middleware';
import { createExecuteLimiter } from '../../middlewares/rateLimit.middleware';
import { requireCommand, requireCommandPermission, requireRole } from '../../middlewares/role.middleware';

export function createCommandRouter(commandController: CommandController): Router {
  const router = Router();
  // verify -> rate limit -> non-empty command -> role (operator|admin) -> permit(role, command)
  router.post(
    '/execute-command',
    authMiddleware,
    createExecuteLimiter(),
    requireCommand,
    requireRole('operator', 'admin'),
    requireCommandPermission,
    commandController.runCommand
  );
  router.get('/allowed-commands', authMiddleware, requireRole('operator', 'admin'), commandController.allowedCommands);
  return router;
}
