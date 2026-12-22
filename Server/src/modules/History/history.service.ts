import { Between, FindOptionsWhere, LessThanOrEqual, MoreThanOrEqual, Repository } from "typeorm";
import { ExecutionRecord } from "../../types/types";
import { CommandExecutionLog } from "../../Entity/CommandExecutionLog";
import { HistoryItem, HistoryPage, HistoryQuery, IHistoryService } from "../../Interfaces/IHistoryService";

/** Whitelists the public fields of the row and its relations. */
export function toHistoryItem(row: CommandExecutionLog): HistoryItem {
  return {
    id: row.id,
    command: row.command,
    output: row.output,
    exitCode: row.exitCode,
    success: row.success,
    startedAt: row.startedAt,
    durationMs: row.durationMs,
    truncated: row.truncated,
    user: { id: row.user.id, username: row.user.username },
    server: { id: row.server.id, name: row.server.name, host: row.server.host },
  };
}

export class HistoryService implements IHistoryService {
  constructor(private repo: Repository<CommandExecutionLog>) {}

  /** Append-only (I2): INSERT only. startedAt is stored as-is (UTC, timestamptz). */
  async saveHistory(record: ExecutionRecord): Promise<void> {
    await this.repo.insert({ ...record });
  }

  async getHistory(query: HistoryQuery): Promise<HistoryPage> {
    const where: FindOptionsWhere<CommandExecutionLog> = {};
    if (query.userId !== undefined) where.userId = query.userId;
    if (query.serverId !== undefined) where.serverId = query.serverId;
    if (query.success !== undefined) where.success = query.success;
    if (query.from && query.to) where.startedAt = Between(query.from, query.to);
    else if (query.from) where.startedAt = MoreThanOrEqual(query.from);
    else if (query.to) where.startedAt = LessThanOrEqual(query.to);

    const [rows, total] = await this.repo.findAndCount({
      where,
      relations: { user: true, server: true },
      select: {
        id: true,
        command: true,
        output: true,
        exitCode: true,
        success: true,
        startedAt: true,
        durationMs: true,
        truncated: true,
        user: { id: true, username: true },
        server: { id: true, name: true, host: true },
      },
      // I4: newest first; id breaks ties between rows with the same startedAt.
      order: { startedAt: "DESC", id: "DESC" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return { items: rows.map(toHistoryItem), page: query.page, limit: query.limit, total };
  }
}
