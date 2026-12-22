import { ExecutionRecord } from "../../types/types";
import { CommandExecutionLog } from "../../Entity/CommandExecutionLog";
import { Repository } from "typeorm";
import { IHistoryService } from "../../Interfaces/IHistoryService";

export class HistoryService implements IHistoryService {
  constructor(private repo: Repository<CommandExecutionLog>) {}

  /** Append-only (I2): INSERT only. startedAt is stored as-is (UTC, timestamptz). */
  async saveHistory(record: ExecutionRecord): Promise<void> {
    await this.repo.insert({ ...record });
  }

  // fetch all records, newest first (I4)
  async getHistory(): Promise<CommandExecutionLog[]> {
    return this.repo.find({
      order: { startedAt: "DESC" },
    });
  }
}
