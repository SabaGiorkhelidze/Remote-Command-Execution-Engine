import { ExecutionRecord } from "../types/types";
import { CommandExecutionLog } from "../Entity/CommandExecutionLog";

export interface IHistoryService {
  /** Writes exactly one log row. Rejects if the row could not be written. */
  saveHistory(record: ExecutionRecord): Promise<void>;
  getHistory(): Promise<CommandExecutionLog[]>;
}
