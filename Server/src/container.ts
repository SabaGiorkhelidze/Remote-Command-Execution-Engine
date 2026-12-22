import Docker from "dockerode";

import { AppDataSource } from "./config/data-source";
import { CommandExecutionLog } from "./Entity/CommandExecutionLog";
import { User } from "./Entity/User";
import { Server } from "./Entity/Server";

import { ServerService } from "./modules/Servers/server.service";
import { ServerController } from "./modules/Servers/server.controller";

import { UserService } from "./modules/User/user.service";
import { AuthController } from "./modules/Auth/auth.controller";
import { UserController } from "./modules/User/user.controller";

import { HistoryService } from "./modules/History/history.service";
import { HistoryController } from "./modules/History/history.controller";

import { CommandService } from "./modules/Command/command.service";
import { CommandController } from "./modules/Command/command.controller";
import { Ssh2Executor } from "./modules/Command/ssh2.executor";
import { getExecutionLimits } from "./config/env";

import { DockerService } from "./modules/docker/docker.service";
import { DockerController } from "./modules/docker/docker.controller";

import { GitService } from "./modules/git/git.service";
import { GitController } from "./modules/git/git.controller";




const userService = new UserService(AppDataSource.getRepository(User));
export const authController = new AuthController(userService);
export const userController = new UserController(userService);

const historyService = new HistoryService(AppDataSource.getRepository(CommandExecutionLog));
export const historyController = new HistoryController(historyService);

const serverService = new ServerService(AppDataSource.getRepository(Server));
export const serverController = new ServerController(serverService);

const commandService = new CommandService(historyService, serverService, new Ssh2Executor(), getExecutionLimits());
export const commandController = new CommandController(commandService);

const dockerService = new DockerService(new Docker());
export const dockerController = new DockerController(dockerService);

const gitService = new GitService();
export const gitController = new GitController(gitService);

export { historyService };