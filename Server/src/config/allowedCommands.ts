/**
 * Commands an `operator` may run (admins may run anything, viewers nothing).
 * Matched against the trimmed command; start read-only.
 */
export const allowedCommands: RegExp[] = [
  /^df( -h)?$/,
  /^uptime$/,
  /^free( -m)?$/,
  /^whoami$/,
  /^ls( .*)?$/,
  /^cat \/var\/log\/[\w./-]+$/,
  /^systemctl status [\w@.-]+$/,
];
