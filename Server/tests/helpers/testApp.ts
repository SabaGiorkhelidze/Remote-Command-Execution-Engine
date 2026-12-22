import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import express, { Express } from "express";

import { createApp } from "../../src/app";
import { CommandExecutionLog } from "../../src/Entity/CommandExecutionLog";
import { Server } from "../../src/Entity/Server";
import { User } from "../../src/Entity/User";
import { IDockerService } from "../../src/Interfaces/IDockerService";
import { IGitService } from "../../src/Interfaces/IGitService";
import { IHistoryService } from "../../src/Interfaces/IHistoryService";
import { ISshExecutor, SshRunOptions } from "../../src/Interfaces/ISshExecutor";
import { generateToken } from "../../src/middlewares/token.middleware";
import { AuthController } from "../../src/modules/Auth/auth.controller";
import { CommandController } from "../../src/modules/Command/command.controller";
import { CommandService } from "../../src/modules/Command/command.service";
import { DockerController } from "../../src/modules/docker/docker.controller";
import { GitController } from "../../src/modules/git/git.controller";
import { HistoryController } from "../../src/modules/History/history.controller";
import { HistoryService } from "../../src/modules/History/history.service";
import { ServerController } from "../../src/modules/Servers/server.controller";
import { ServerService } from "../../src/modules/Servers/server.service";
import { UserController } from "../../src/modules/User/user.controller";
import { UserService } from "../../src/modules/User/user.service";
import { Role } from "../../src/types/auth";
import { FakeSshExecutor, RecordingHistoryService } from "./fakes";
import { InMemoryRepository } from "./memoryRepo";

export const TEST_PASSWORD = "correct-horse-battery";
const PASSWORD_HASH = bcrypt.hashSync(TEST_PASSWORD, 4);

/** A private-key file on disk with recognisable content, for I5 checks. */
export function createTempKey(): { path: string; content: string } {
  const content = `-----BEGIN OPENSSH PRIVATE KEY-----\nFAKE-KEY-MATERIAL-${randomBytes(8).toString("hex")}\n-----END OPENSSH PRIVATE KEY-----\n`;
  const file = path.join(os.tmpdir(), `rcee-test-key-${randomBytes(6).toString("hex")}`);
  fs.writeFileSync(file, content);
  return { path: file, content };
}

export function fakeDockerService(): jest.Mocked<IDockerService> {
  return {
    startContainer: jest.fn().mockResolvedValue({ id: "c0ffee" }),
    getAllContainers: jest.fn().mockResolvedValue([]),
    getContainerById: jest.fn().mockResolvedValue({ Id: "c0ffee" }),
    getLogsFromContainerById: jest.fn().mockResolvedValue(["2026-01-01T00:00:00Z hello"]),
  };
}

export function fakeGitService(): jest.Mocked<IGitService> {
  return {
    fetchGitReposForUser: jest.fn().mockResolvedValue([]),
    fetchCommitsForRepo: jest.fn().mockResolvedValue([]),
  };
}

export interface TestAppOptions {
  /** "recording" (default): IHistoryService mock; "repository": real HistoryService over an in-memory repo. */
  history?: "recording" | "repository";
  ssh?: ISshExecutor;
  limits?: SshRunOptions;
  docker?: IDockerService;
  /** Delay inside the recording saveHistory, to make ordering bugs observable. */
  saveDelayMs?: number;
}

export interface TestApp {
  app: Express;
  /** "saveHistory" / "response" in the order they happened. */
  events: string[];
  recording: RecordingHistoryService;
  historyService: IHistoryService;
  logRepo: InMemoryRepository<CommandExecutionLog>;
  userRepo: InMemoryRepository<User>;
  serverRepo: InMemoryRepository<Server>;
  serverService: ServerService;
  ssh: ISshExecutor;
  docker: IDockerService;
  server: { id: number };
  key: { path: string; content: string };
  users: Record<Role, User>;
  token: (role: Role) => string;
  userService: UserService;
}

/**
 * The real Express app (real routes, middleware, controllers and services) with
 * the external systems replaced: in-memory repositories instead of PostgreSQL and
 * an ISshExecutor fake (or ssh2 fake client) instead of a real SSH server.
 */
export async function buildTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const events: string[] = [];

  // PostgreSQL defaults: isActive = true, createdAt = now().
  const userRepo = new InMemoryRepository<User>(undefined, () => ({ isActive: true, createdAt: new Date() }));
  const serverRepo = new InMemoryRepository<Server>();
  // Hydrates relations with FULL rows (incl. passwordHash / keyRef) to prove the mapper whitelists.
  const logRepo = new InMemoryRepository<CommandExecutionLog>((row) => ({
    ...row,
    user: userRepo.rows.find((u) => u.id === row.userId)!,
    server: serverRepo.rows.find((s) => s.id === row.serverId)!,
  }));

  const users = {} as Record<Role, User>;
  for (const role of ["admin", "operator", "viewer"] as Role[]) {
    users[role] = await userRepo.save(
      userRepo.create({ username: `${role}-user`, passwordHash: PASSWORD_HASH, role, email: null })
    );
  }

  const userService = new UserService(userRepo.asRepository());
  const serverService = new ServerService(serverRepo.asRepository());
  const key = createTempKey();
  const server = await serverService.create({
    name: "test-box",
    host: "10.0.0.5",
    port: 22,
    sshUser: "deploy",
    keyRef: key.path,
  });

  const recording = new RecordingHistoryService(events, options.saveDelayMs);
  const historyService: IHistoryService =
    options.history === "repository" ? new HistoryService(logRepo.asRepository()) : recording;
  const ssh = options.ssh ?? new FakeSshExecutor();
  const docker = options.docker ?? fakeDockerService();
  const commandService = new CommandService(
    historyService,
    serverService,
    ssh,
    options.limits ?? { timeoutMs: 1000, maxOutputBytes: 1024 * 1024 }
  );

  const inner = createApp({
    authController: new AuthController(userService),
    userController: new UserController(userService),
    serverController: new ServerController(serverService),
    commandController: new CommandController(commandService),
    historyController: new HistoryController(historyService),
    gitController: new GitController(fakeGitService()),
    dockerController: new DockerController(docker),
    identities: userService,
  });

  // Records when the HTTP response has been sent, relative to saveHistory.
  const app = express();
  app.use((_req, res, next) => {
    res.on("finish", () => events.push("response"));
    next();
  });
  app.use(inner);

  return {
    app,
    events,
    recording,
    historyService,
    logRepo,
    userRepo,
    serverRepo,
    serverService,
    ssh,
    docker,
    server,
    key,
    users,
    token: (role: Role) => generateToken(users[role].id, users[role].username, role),
    userService,
  };
}

/** Everything written to the console during the current test (console is spied in silence-console.ts). */
export function consoleOutput(): string {
  const spies = [console.log, console.warn, console.error] as unknown as jest.Mock[];
  return spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(" "))).join("\n");
}
