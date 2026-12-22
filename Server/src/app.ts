import express, { Express } from 'express';
import { AuthController } from './modules/Auth/auth.controller';
import { UserController } from './modules/User/user.controller';
import { ServerController } from './modules/Servers/server.controller';
import { CommandController } from './modules/Command/command.controller';
import { HistoryController } from './modules/History/history.controller';
import { GitController } from './modules/git/git.controller';
import { DockerController } from './modules/docker/docker.controller';
import { createAuthRouter } from './modules/Auth/auth.route';
import { createUserRouter } from './modules/User/user.route';
import { createServerRouter } from './modules/Servers/server.route';
import { createCommandRouter } from './modules/Command/command.route';
import { createHistoryRouter } from './modules/History/history.route';
import { createGitRouter } from './modules/git/git.route';
import { createDockerRouter } from './modules/docker/docker.route';

export interface AppControllers {
  authController: AuthController;
  userController: UserController;
  serverController: ServerController;
  commandController: CommandController;
  historyController: HistoryController;
  gitController: GitController;
  dockerController: DockerController;
}

/** Builds the Express app from already-wired controllers (see container.ts; tests inject mocks). */
export function createApp(controllers: AppControllers): Express {
  const app = express();

  app.use(express.json());

  app.use('/api/auth', createAuthRouter(controllers.authController));
  app.use('/api/users', createUserRouter(controllers.userController));
  app.use('/api/servers', createServerRouter(controllers.serverController));
  app.use('/api/ssh', createCommandRouter(controllers.commandController));
  app.use('/api/getCommandHistory', createHistoryRouter(controllers.historyController));
  app.use('/api/git', createGitRouter(controllers.gitController));
  app.use('/api/docker', createDockerRouter(controllers.dockerController));

  return app;
}
