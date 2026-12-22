import { Request, Response } from "express";
import { IServerService, UpdateServerInput } from "../../Interfaces/IServerService";
import { ConflictError, NotFoundError } from "../../utils/errors";

function parseId(value: unknown): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function isPort(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 65535;
}

const STRING_FIELDS = ["name", "host", "sshUser", "keyRef"] as const;

/** Admin-only server registry. Responses never contain keyRef. */
export class ServerController {
  constructor(private serverService: IServerService) {}

  list = async (_request: Request, response: Response): Promise<void> => {
    try {
      response.status(200).json({ servers: await this.serverService.list() });
    } catch {
      response.status(500).json({ error: "Failed to list servers" });
    }
  };

  activeOptions = async (_request: Request, response: Response): Promise<void> => {
    try {
      response.status(200).json({ servers: await this.serverService.listActiveOptions() });
    } catch {
      response.status(500).json({ error: "Failed to list servers" });
    }
  };

  create = async (request: Request, response: Response): Promise<void> => {
    const { name, host, port, sshUser, keyRef } = request.body ?? {};
    if (!isNonEmptyString(name) || !isNonEmptyString(host) || !isNonEmptyString(sshUser) || !isNonEmptyString(keyRef)) {
      response.status(400).json({ error: "name, host, sshUser and keyRef are required" });
      return;
    }
    if (port !== undefined && !isPort(port)) {
      response.status(400).json({ error: "port must be an integer between 1 and 65535" });
      return;
    }

    try {
      const server = await this.serverService.create({ name: name.trim(), host: host.trim(), port, sshUser: sshUser.trim(), keyRef });
      response.status(201).json({ server });
    } catch (error) {
      this.handleError(error, response, "Failed to create server");
    }
  };

  update = async (request: Request, response: Response): Promise<void> => {
    const id = parseId(request.params.id);
    if (id === null) {
      response.status(400).json({ error: "Invalid server id" });
      return;
    }

    const body = request.body ?? {};
    const patch: UpdateServerInput = {};
    for (const field of STRING_FIELDS) {
      if (body[field] === undefined) continue;
      if (!isNonEmptyString(body[field])) {
        response.status(400).json({ error: `${field} must be a non-empty string` });
        return;
      }
      patch[field] = field === "keyRef" ? body[field] : body[field].trim();
    }
    if (body.port !== undefined) {
      if (!isPort(body.port)) {
        response.status(400).json({ error: "port must be an integer between 1 and 65535" });
        return;
      }
      patch.port = body.port;
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        response.status(400).json({ error: "isActive must be a boolean" });
        return;
      }
      patch.isActive = body.isActive;
    }

    try {
      response.status(200).json({ server: await this.serverService.update(id, patch) });
    } catch (error) {
      this.handleError(error, response, "Failed to update server");
    }
  };

  remove = async (request: Request, response: Response): Promise<void> => {
    const id = parseId(request.params.id);
    if (id === null) {
      response.status(400).json({ error: "Invalid server id" });
      return;
    }
    try {
      response.status(200).json({ server: await this.serverService.deactivate(id) });
    } catch (error) {
      this.handleError(error, response, "Failed to deactivate server");
    }
  };

  private handleError(error: unknown, response: Response, fallback: string): void {
    if (error instanceof NotFoundError) {
      response.status(404).json({ error: error.message });
    } else if (error instanceof ConflictError) {
      response.status(409).json({ error: error.message });
    } else {
      response.status(500).json({ error: fallback });
    }
  }
}
