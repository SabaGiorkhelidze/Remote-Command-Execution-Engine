import { ExecutionRecord } from "../types/types";

export interface HistoryQuery {
  page: number;
  /** 1..100 */
  limit: number;
  userId?: number;
  serverId?: number;
  success?: boolean;
  from?: Date;
  to?: Date;
}

/** A log row as returned by the API: never contains passwordHash or keyRef. */
export interface HistoryItem {
  id: number;
  command: string;
  output: string;
  exitCode: number | null;
  success: boolean;
  startedAt: Date;
  durationMs: number;
  truncated: boolean;
  user: { id: number; username: string };
  server: { id: number; name: string; host: string };
}

export interface HistoryPage {
  items: HistoryItem[];
  page: number;
  limit: number;
  total: number;
}

export interface IHistoryService {
  /** Writes exactly one log row (INSERT only). Rejects if the row could not be written. */
  saveHistory(record: ExecutionRecord): Promise<void>;
  /** Newest first (I4): ORDER BY startedAt DESC. */
  getHistory(query: HistoryQuery): Promise<HistoryPage>;
}
