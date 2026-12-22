export const ROLES = ["viewer", "operator", "admin"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Identity extracted from a verified JWT and attached to `req.user`. */
export interface AuthUser {
  userId: number;
  username: string;
  role: Role;
}
