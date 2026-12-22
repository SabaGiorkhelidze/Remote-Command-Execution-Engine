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
import { createCorsMiddleware, DEV_CLIENT_ORIGIN } from './config/cors';
import { createAuthMiddleware } from './middlewares/auth.middleware';
import { IIdentityLookup } from './Interfaces/IUserService';

export interface AppControllers {
  authController: AuthController;
  userController: UserController;
  serverController: ServerController;
  commandController: CommandController;
  historyController: HistoryController;
  gitController: GitController;
  dockerController: DockerController;
  /** Loads the current identity for each authenticated request (inactive/missing user -> 401). */
  identities: IIdentityLookup;
}

export interface AppOptions {
  /** Browser origins allowed by CORS (see config/cors.ts). */
  corsOrigins?: string[];
}

/** Builds the Express app from already-wired controllers (see container.ts; tests inject mocks). */
export function createApp(controllers: AppControllers, options: AppOptions = {}): Express {
  const app = express();

  app.use(createCorsMiddleware(options.corsOrigins ?? [DEV_CLIENT_ORIGIN]));
  app.use(express.json());

  const auth = createAuthMiddleware(controllers.identities);

  app.use('/api/auth', createAuthRouter(controllers.authController, auth));
  app.use('/api/users', createUserRouter(controllers.userController, auth));
  app.use('/api/servers', createServerRouter(controllers.serverController, auth));
  app.use('/api/ssh', createCommandRouter(controllers.commandController, auth));
  app.use('/api/getCommandHistory', createHistoryRouter(controllers.historyController, auth));
  app.use('/api/git', createGitRouter(controllers.gitController, auth));
  app.use('/api/docker', createDockerRouter(controllers.dockerController, auth));

  return app;
}
