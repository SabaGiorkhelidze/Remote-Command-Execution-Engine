import { AuthUser } from "./auth";

// Extends Express's Request so `req.user` is typed everywhere (no `as any`).
// Set only by the auth middleware, after the JWT has been verified and the user
// has been loaded from the database (active users only; role from the DB).
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
