import { allowedCommands } from "../config/allowedCommands";
import { Role } from "../types/auth";

/**
 * The command is executed by the remote shell, so a regex such as `^ls( .*)?$`
 * would also accept `ls /; rm -rf /`. For operators we therefore additionally
 * reject shell metacharacters (command chaining, substitution, redirection)
 * and `..` path segments (e.g. `cat /var/log/../../etc/shadow`).
 */
const SHELL_METACHARACTERS = /[;&|`$<>\\\n\r]/;
const PARENT_DIR_SEGMENT = /(^|[\s/])\.\.(\/|\s|$)/;

export function isAllowListed(command: string): boolean {
  const normalized = command.trim();
  if (SHELL_METACHARACTERS.test(normalized) || PARENT_DIR_SEGMENT.test(normalized)) {
    return false;
  }
  return allowedCommands.some((pattern) => pattern.test(normalized));
}

/** permit(role, command) from the model. */
export function canExecuteCommand(role: Role, command: string): boolean {
  switch (role) {
    case "admin":
      return true;
    case "operator":
      return isAllowListed(command);
    default:
      return false;
  }
}
