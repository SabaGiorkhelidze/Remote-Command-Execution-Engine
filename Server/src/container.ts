import Docker from "dockerode";
import { DataSource } from "typeorm";

import { AppControllers } from "./app";
import { getExecutionLimits } from "./config/env";
import { CommandExecutionLog } from "./Entity/CommandExecutionLog";
import { User } from "./Entity/User";
import { Server } from "./Entity/Server";

import { UserService } from "./modules/User/user.service";
import { UserController } from "./modules/User/user.controller";
import { AuthController } from "./modules/Auth/auth.controller";
import { ServerService } from "./modules/Servers/server.service";
import { ServerController } from "./modules/Servers/server.controller";
import { HistoryService } from "./modules/History/history.service";
import { HistoryController } from "./modules/History/history.controller";
import { CommandService } from "./modules/Command/command.service";
import { CommandController } from "./modules/Command/command.controller";
import { Ssh2Executor } from "./modules/Command/ssh2.executor";
import { DockerService } from "./modules/docker/docker.service";
import { DockerController } from "./modules/docker/docker.controller";
import { GitService } from "./modules/git/git.service";
import { GitController } from "./modules/git/git.controller";

/** Composition root: wires the real implementations (TypeORM, ssh2, dockerode, axios). */
export function buildContainer(dataSource: DataSource): AppControllers {
  const userService = new UserService(dataSource.getRepository(User));
  const serverService = new ServerService(dataSource.getRepository(Server));
  const historyService = new HistoryService(dataSource.getRepository(CommandExecutionLog));
  const commandService = new CommandService(historyService, serverService, new Ssh2Executor(), getExecutionLimits());

  return {
    authController: new AuthController(userService),
    userController: new UserController(userService),
    serverController: new ServerController(serverService),
    commandController: new CommandController(commandService),
    historyController: new HistoryController(historyService),
    dockerController: new DockerController(new DockerService(new Docker())),
    gitController: new GitController(new GitService()),
    identities: userService,
  };
}
