import { Request, Response } from "express";
import { IHistoryService } from "../../Interfaces/IHistoryService";
import { parseHistoryQuery } from "./history.query";

export class HistoryController {
  constructor(private historyService: IHistoryService) {}

  runHistoryService = async (request: Request, response: Response): Promise<void> => {
    const parsed = parseHistoryQuery(request.query as Record<string, unknown>);
    if (!parsed.ok) {
      response.status(400).json({ error: parsed.error });
      return;
    }

    try {
      const { items, page, limit, total } = await this.historyService.getHistory(parsed.value);
      response.status(200).json({ history: items, page, limit, total });
    } catch {
      response.status(500).json({ message: "Error retrieving history" });
    }
  };
}
