import { Request, Response } from 'express';
import { ICommandService } from '../../Interfaces/ICommandService';
import { AuditLogError, NotFoundError } from '../../utils/errors';

export class CommandController {
  constructor(private commandService: ICommandService) {}

  runCommand = async (req: Request, res: Response): Promise<void> => {
    const { serverId, command } = req.body ?? {};

    if (typeof command !== 'string' || command.trim() === '') {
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
      const { stdout, stderr, exitCode, durationMs, error } = result;

      if (exitCode === 0) {
        res.status(200).json({ success: true, stdout, exitCode, durationMs });
      } else if (error) {
        res.status(500).json({ success: false, error, exitCode, durationMs });
      } else {
        res.status(500).json({ success: false, stderr, exitCode, durationMs });
      }
    } catch (error) {
      if (error instanceof NotFoundError) {
        res.status(404).json({ success: false, error: error.message });
        return;
      }
      if (error instanceof AuditLogError) {
        // Fail closed: no command output without a log row.
        res.status(500).json({ error: 'Audit log write failed' });
        return;
      }
      res.status(500).json({ success: false, error: 'Command execution failed' });
    }
  };
}
