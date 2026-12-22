export const API_URL = (import.meta.env.VITE_API_URL ?? "http://localhost:3000").replace(/\/+$/, "");

/** A non-2xx answer (status 0 = network error). `body` is the parsed JSON body, if any. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown
  ) {
    super(`HTTP ${status}`);
  }

  /** The `error` / `message` field the API puts in error bodies. */
  get serverMessage(): string | undefined {
    if (this.body && typeof this.body === "object") {
      const b = this.body as { error?: unknown; message?: unknown };
      if (typeof b.error === "string") return b.error;
      if (typeof b.message === "string") return b.message;
    }
    return undefined;
  }
}

// The token lives in memory here (mirrored in sessionStorage by AuthContext).
let authToken: string | null = null;
let onUnauthorized: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  /** false for the login call: no Authorization header, and a 401 is not a session expiry. */
  auth?: boolean;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const useAuth = options.auth !== false;
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (useAuth && authToken) headers.Authorization = `Bearer ${authToken}`;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(0, { error: `Cannot reach the API at ${API_URL}` });
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = { error: text };
    }
  }

  if (response.status === 401 && useAuth) onUnauthorized?.();
  if (!response.ok) throw new ApiError(response.status, body);
  return body as T;
}

/** Human-readable message for an error from `api()`. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : String(error);
  const message = error.serverMessage;
  switch (error.status) {
    case 0:
      return message ?? "Network error";
    case 400:
      return `Bad request: ${message ?? "invalid input"}`;
    case 401:
      return "Your session has expired. Please sign in again.";
    case 403:
      return `Not allowed: ${message ?? "your role cannot do this"}`;
    case 404:
      return `Not found: ${message ?? "the resource does not exist"}`;
    case 409:
      return `Conflict: ${message ?? "already exists"}`;
    case 429:
      return "Too many requests. Wait a minute and try again.";
    default:
      return `Server error (${error.status}): ${message ?? "unexpected error"}`;
  }
}
