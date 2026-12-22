import type { Role } from "./api/types";

export interface NavItem {
  to: string;
  label: string;
  roles: Role[];
}

/**
 * Navigation by role. Hiding items is only a convenience: the API enforces
 * every permission itself and answers 403 otherwise.
 */
export const NAV: NavItem[] = [
  { to: "/run", label: "Run command", roles: ["operator", "admin"] },
  { to: "/history", label: "History", roles: ["viewer", "operator", "admin"] },
  { to: "/docker", label: "Docker", roles: ["viewer", "operator", "admin"] },
  { to: "/servers", label: "Servers", roles: ["admin"] },
  { to: "/users", label: "Users", roles: ["admin"] },
];

export function navFor(role: Role): NavItem[] {
  return NAV.filter((item) => item.roles.includes(role));
}

export function homeFor(role: Role): string {
  return navFor(role)[0]?.to ?? "/history";
}
