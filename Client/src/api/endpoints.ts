import { api } from "./client";
import type {
  ContainerInspect,
  ContainerSummary,
  ExecuteResult,
  HistoryFilters,
  HistoryPage,
  PublicServer,
  ServerOption,
  StartContainerInput,
  UserOption,
} from "./types";

export interface ServerInput {
  name: string;
  host: string;
  port?: number;
  sshUser: string;
  keyRef?: string;
  isActive?: boolean;
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") qs.set(key, String(value));
  }
  return qs.toString();
}

export const Api = {
  login: (username: string, password: string) =>
    api<{ token: string }>("/api/auth/login", { method: "POST", body: { username, password }, auth: false }),

  // commands
  execute: (serverId: number, command: string) =>
    api<ExecuteResult>("/api/ssh/execute-command", { method: "POST", body: { serverId, command } }),
  allowedCommands: () => api<{ patterns: string[] }>("/api/ssh/allowed-commands"),

  // history
  history: (filters: HistoryFilters) => api<HistoryPage>(`/api/getCommandHistory?${query({ ...filters })}`),

  // lookups (all roles)
  activeServers: () => api<{ servers: ServerOption[] }>("/api/servers/active"),
  userOptions: () => api<{ users: UserOption[] }>("/api/users/options"),

  // servers (admin)
  servers: () => api<{ servers: PublicServer[] }>("/api/servers"),
  createServer: (input: ServerInput) => api<{ server: PublicServer }>("/api/servers", { method: "POST", body: input }),
  updateServer: (id: number, input: Partial<ServerInput>) =>
    api<{ server: PublicServer }>(`/api/servers/${id}`, { method: "PATCH", body: input }),
  deactivateServer: (id: number) => api<{ server: PublicServer }>(`/api/servers/${id}`, { method: "DELETE" }),

  // docker
  containers: () => api<{ success: boolean; listOfContainers: ContainerSummary[] }>("/api/docker/get-containers"),
  container: (id: string) =>
    api<{ success: boolean; containerInfo: ContainerInspect }>(`/api/docker/get-container/${encodeURIComponent(id)}`),
  containerLogs: (id: string, tail: number) =>
    api<{ success: boolean; logs: string[] }>(`/api/docker/containers/${encodeURIComponent(id)}/logs?${query({ tail })}`),
  startContainer: (input: StartContainerInput) =>
    api<{ message: string; id: string }>("/api/docker/start-container", { method: "POST", body: input }),
};
