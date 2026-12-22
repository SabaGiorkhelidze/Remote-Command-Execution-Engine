import { HistoryQuery } from "../../Interfaces/IHistoryService";

export const DEFAULT_HISTORY_LIMIT = 20;
export const MAX_HISTORY_LIMIT = 100;

type ParseResult = { ok: true; value: HistoryQuery } | { ok: false; error: string };

function single(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function positiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n > 0 ? n : null;
}

function isoDate(value: string): Date | null {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * ?page=1&limit=20 (limit capped at 100), ?userId=, ?serverId=, ?success=true|false,
 * ?from=, ?to= (ISO dates).
 */
export function parseHistoryQuery(query: Record<string, unknown>): ParseResult {
  const value: HistoryQuery = { page: 1, limit: DEFAULT_HISTORY_LIMIT };

  for (const key of ["page", "limit", "userId", "serverId"] as const) {
    const raw = single(query[key]);
    if (raw === undefined) continue;
    const n = positiveInt(raw);
    if (n === null) return { ok: false, error: `${key} must be a positive integer` };
    value[key] = key === "limit" ? Math.min(n, MAX_HISTORY_LIMIT) : n;
  }

  const success = single(query.success);
  if (success !== undefined) {
    if (success !== "true" && success !== "false") {
      return { ok: false, error: "success must be true or false" };
    }
    value.success = success === "true";
  }

  for (const key of ["from", "to"] as const) {
    const raw = single(query[key]);
    if (raw === undefined) continue;
    const date = isoDate(raw);
    if (!date) return { ok: false, error: `${key} must be an ISO date` };
    value[key] = date;
  }

  if (value.from && value.to && value.from > value.to) {
    return { ok: false, error: "from must not be after to" };
  }

  return { ok: true, value };
}
