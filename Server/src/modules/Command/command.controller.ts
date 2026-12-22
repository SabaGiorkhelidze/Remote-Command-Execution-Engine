import { Request, Response } from 'express';
import { ICommandService } from '../../Interfaces/ICommandService';
import { NotFoundError } from '../../utils/errors';

export class CommandController {
  constructor(private commandService: ICommandService) {}

  runCommand = async (req: Request, res: Response): Promise<void> => {
    const { serverId, command } = req.body ?? {};

    if (!command) {
      res.status(400).json({ error: 'Command is required' });
      return;
    }
    if (!Number.isInteger(serverId) || serverId <= 0) {
      res.status(400).json({ error: 'serverId must be a positive integer' });
      return;
    }

    if (!req.user) {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }

    try {
      const result = await this.commandService.executeRemoteCommand(req.user, serverId, command);
      res.status(200).json({ success: true, result });
    } catch (error: any) {
      if (error instanceof NotFoundError) {
        res.status(404).json({ success: false, error: error.message });
        return;
      }
      res.status(500).json({ success: false, error: error.message });
    }
  }
}
