import dotenv from "dotenv";

dotenv.config();

/** Env vars without which the API must refuse to start. */
const REQUIRED_ENV = ["JWT_SECRET"] as const;

/**
 * Fail fast at startup when a required env var is missing.
 * Only variable NAMES are ever reported, never their values.
 */
export function assertRequiredEnv(): void {
  const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variable(s): ${missing.join(", ")}`);
  }
}

/** Read lazily so tests and scripts can set the value before first use. */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not configured");
  return secret;
}

function positiveIntFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export const DEFAULT_COMMAND_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;

/** COMMAND_TIMEOUT_MS (default 30000) and MAX_OUTPUT_BYTES per stream (default 1 MB). */
export function getExecutionLimits(): { timeoutMs: number; maxOutputBytes: number } {
  return {
    timeoutMs: positiveIntFromEnv("COMMAND_TIMEOUT_MS", DEFAULT_COMMAND_TIMEOUT_MS),
    maxOutputBytes: positiveIntFromEnv("MAX_OUTPUT_BYTES", DEFAULT_MAX_OUTPUT_BYTES),
  };
}
