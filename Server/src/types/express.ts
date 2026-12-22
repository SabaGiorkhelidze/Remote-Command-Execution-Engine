import { AuthUser } from "./auth";

// Extends Express's Request so `req.user` is typed everywhere (no `as any`).
// Set only by authMiddleware after the JWT has been verified.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export {};
