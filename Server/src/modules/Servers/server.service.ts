import { Repository } from "typeorm";
import { Server } from "../../Entity/Server";
import {
  CreateServerInput,
  ExecutionTarget,
  IServerService,
  PublicServer,
  ServerOption,
  UpdateServerInput,
} from "../../Interfaces/IServerService";
import { ConflictError, NotFoundError } from "../../utils/errors";

/** Whitelists the public fields, so keyRef can never leak even if it was loaded. */
export function toPublicServer(server: Server): PublicServer {
  return {
    id: server.id,
    name: server.name,
    host: server.host,
    port: server.port,
    sshUser: server.sshUser,
    isActive: server.isActive,
  };
}

export class ServerService implements IServerService {
  constructor(private repo: Repository<Server>) {}

  async list(): Promise<PublicServer[]> {
    const servers = await this.repo.find({ order: { id: "ASC" } });
    return servers.map(toPublicServer);
  }

  async listActiveOptions(): Promise<ServerOption[]> {
    const servers = await this.repo.find({ where: { isActive: true }, order: { name: "ASC" } });
    return servers.map((s) => ({ id: s.id, name: s.name, host: s.host }));
  }

  async create(input: CreateServerInput): Promise<PublicServer> {
    await this.assertNameFree(input.name);
    const saved = await this.repo.save(
      this.repo.create({
        name: input.name,
        host: input.host,
        port: input.port ?? 22,
        sshUser: input.sshUser,
        keyRef: input.keyRef,
        isActive: true,
      })
    );
    return toPublicServer(saved);
  }

  async update(id: number, input: UpdateServerInput): Promise<PublicServer> {
    const server = await this.findOrFail(id);
    if (input.name !== undefined && input.name !== server.name) {
      await this.assertNameFree(input.name);
    }
    if (input.name !== undefined) server.name = input.name;
    if (input.host !== undefined) server.host = input.host;
    if (input.port !== undefined) server.port = input.port;
    if (input.sshUser !== undefined) server.sshUser = input.sshUser;
    if (input.keyRef !== undefined) server.keyRef = input.keyRef;
    if (input.isActive !== undefined) server.isActive = input.isActive;
    return toPublicServer(await this.repo.save(server));
  }

  async deactivate(id: number): Promise<PublicServer> {
    return this.update(id, { isActive: false });
  }

  async getExecutionTarget(id: number): Promise<ExecutionTarget> {
    const server = await this.repo.findOne({
      where: { id, isActive: true },
      select: { id: true, name: true, host: true, port: true, sshUser: true, keyRef: true, isActive: true },
    });
    if (!server) throw new NotFoundError(`Server ${id} not found or inactive`);
    return {
      id: server.id,
      name: server.name,
      host: server.host,
      port: server.port,
      sshUser: server.sshUser,
      keyRef: server.keyRef,
    };
  }

  private async findOrFail(id: number): Promise<Server> {
    const server = await this.repo.findOne({ where: { id } });
    if (!server) throw new NotFoundError(`Server ${id} not found`);
    return server;
  }

  private async assertNameFree(name: string): Promise<void> {
    if (await this.repo.findOne({ where: { name } })) {
      throw new ConflictError(`Server name '${name}' is already in use`);
    }
  }
}
