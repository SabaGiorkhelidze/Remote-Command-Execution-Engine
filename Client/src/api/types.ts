export type Role = "viewer" | "operator" | "admin";

export interface ServerOption {
  id: number;
  name: string;
  host: string;
}

/** As returned by the admin-only /api/servers (never contains keyRef). */
export interface PublicServer extends ServerOption {
  port: number;
  sshUser: string;
  isActive: boolean;
}

export interface UserOption {
  id: number;
  username: string;
}

/** As returned by the admin-only /api/users (never contains passwordHash). */
export interface PublicUser {
  id: number;
  username: string;
  email: string | null;
  role: Role;
  isActive: boolean;
  /** ISO-8601, UTC */
  createdAt: string;
}

export interface UserPage {
  users: PublicUser[];
  page: number;
  limit: number;
  total: number;
}

export interface UserFilters {
  page: number;
  limit: number;
  role?: Role;
  isActive?: boolean;
}

/** GET /api/auth/me: the identity the API currently sees (role from the database). */
export interface Identity {
  id: number;
  username: string;
  role: Role;
}

/** Body of POST /api/ssh/execute-command, for 200 and for 500 (command ran or could not run). */
export interface ExecuteResult {
  success: boolean;
  stdout?: string;
  stderr?: string;
  error?: string;
  exitCode: number | null;
  durationMs: number;
  truncated: boolean;
}

export interface HistoryItem {
  id: number;
  command: string;
  output: string;
  exitCode: number | null;
  success: boolean;
  /** ISO-8601, UTC */
  startedAt: string;
  durationMs: number;
  truncated: boolean;
  user: { id: number; username: string };
  server: { id: number; name: string; host: string };
}

export interface HistoryPage {
  history: HistoryItem[];
  page: number;
  limit: number;
  total: number;
}

export interface HistoryFilters {
  page: number;
  limit: number;
  serverId?: number;
  userId?: number;
  success?: boolean;
  /** ISO-8601 */
  from?: string;
  to?: string;
}

export interface ContainerPort {
  IP?: string;
  PrivatePort: number;
  PublicPort?: number;
  Type: string;
}

/** Docker may send null for `names` / `ports` (seen on real daemons), so both are nullable. */
export interface ContainerSummary {
  id: string;
  names: string[] | null;
  image: string;
  state: string;
  status: string;
  ports: ContainerPort[] | null;
}

/** Subset of dockerode's ContainerInspectInfo that the panel displays. */
export interface ContainerInspect {
  Id: string;
  Name: string;
  Created: string;
  RestartCount?: number;
  Config?: { Image?: string; Cmd?: string[] | null; Tty?: boolean };
  State?: { Status?: string; Running?: boolean; StartedAt?: string; FinishedAt?: string; ExitCode?: number };
  NetworkSettings?: { Ports?: Record<string, { HostIp: string; HostPort: string }[] | null> };
}

export interface StartContainerInput {
  container: string;
  image: string;
  cmd?: string[];
  ports?: Record<string, string>;
}
