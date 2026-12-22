import cors from "cors";
import { RequestHandler } from "express";

export const DEV_CLIENT_ORIGIN = "http://localhost:5173";

/**
 * CLIENT_ORIGIN: comma-separated list of allowed browser origins for the web panel.
 * - production (NODE_ENV=production): required, and "*" is refused (fail fast).
 * - otherwise: defaults to the Vite dev server (http://localhost:5173).
 */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = (env.CLIENT_ORIGIN ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const production = env.NODE_ENV === "production";

  if (production && origins.length === 0) {
    throw new Error("CLIENT_ORIGIN must be set in production");
  }
  if (production && origins.includes("*")) {
    throw new Error('CLIENT_ORIGIN must not be "*" in production');
  }
  return origins.length > 0 ? origins : [DEV_CLIENT_ORIGIN];
}

export function createCorsMiddleware(origins: string[]): RequestHandler {
  return cors({
    origin: origins.includes("*") ? true : origins,
    methods: ["GET", "POST", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  });
}
