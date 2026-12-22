/** A server as it may appear in an API response (never contains keyRef). */
export interface PublicServer {
  id: number;
  name: string;
  host: string;
  port: number;
  sshUser: string;
  isActive: boolean;
}

/** Minimal view for pickers (run page, history filter). */
export interface ServerOption {
  id: number;
  name: string;
  host: string;
}

/** Internal only: what the command service needs to open an SSH session. Never serialize. */
export interface ExecutionTarget {
  id: number;
  name: string;
  host: string;
  port: number;
  sshUser: string;
  keyRef: string;
}

export interface CreateServerInput {
  name: string;
  host: string;
  port?: number;
  sshUser: string;
  keyRef: string;
}

export type UpdateServerInput = Partial<CreateServerInput> & { isActive?: boolean };

export interface IServerService {
  list(): Promise<PublicServer[]>;
  /** Active servers only, as { id, name, host }. */
  listActiveOptions(): Promise<ServerOption[]>;
  /** Throws ConflictError when the name is taken. */
  create(input: CreateServerInput): Promise<PublicServer>;
  /** Throws NotFoundError / ConflictError. */
  update(id: number, input: UpdateServerInput): Promise<PublicServer>;
  /** Soft delete: sets isActive=false. Throws NotFoundError. */
  deactivate(id: number): Promise<PublicServer>;
  /** Throws NotFoundError when the server is unknown or inactive. */
  getExecutionTarget(id: number): Promise<ExecutionTarget>;
}
