import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Api } from "../api/endpoints";
import { setAuthToken, setUnauthorizedHandler } from "../api/client";
import { decodeSession, isExpired, type Session } from "./session";

// sessionStorage (not localStorage): the token is gone when the tab is closed.
const STORAGE_KEY = "rcee.token";

interface AuthContextValue {
  session: Session | null;
  /** Shown on the login page after a forced logout (401, expiry). */
  notice: string | null;
  login(username: string, password: string): Promise<void>;
  logout(notice?: string): void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function restoreSession(): Session | null {
  const token = sessionStorage.getItem(STORAGE_KEY);
  const session = token ? decodeSession(token) : null;
  if (!session || isExpired(session)) {
    sessionStorage.removeItem(STORAGE_KEY);
    return null;
  }
  // Set synchronously: child components may fetch before this provider's effects run.
  setAuthToken(session.token);
  return session;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(restoreSession);
  const [notice, setNotice] = useState<string | null>(null);

  const logout = useCallback((message?: string) => {
    setAuthToken(null);
    sessionStorage.removeItem(STORAGE_KEY);
    setSession(null);
    setNotice(message ?? null);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const { token } = await Api.login(username, password);
    const next = decodeSession(token);
    if (!next) throw new Error("The server returned an unexpected token");
    setAuthToken(token);
    sessionStorage.setItem(STORAGE_KEY, token);
    setNotice(null);
    setSession(next);
  }, []);

  // Any 401 from the API sends the user back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(() => logout("Your session has expired. Please sign in again."));
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // The API reads the role from the database on every request, so an admin's change
  // applies at once. Mirror it for the navigation: ask /api/auth/me on sign-in and
  // whenever the tab regains focus (a deactivated user gets a 401 and is logged out).
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const refresh = () => {
      Api.me()
        .then(({ user }) => {
          if (cancelled) return;
          setSession((current) =>
            current && current.token === token && (current.role !== user.role || current.username !== user.username)
              ? { ...current, role: user.role, username: user.username }
              : current
          );
        })
        .catch(() => undefined); // 401 is handled by the unauthorized handler
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", refresh);
    };
  }, [token]);

  // Log out when the token expires, even without a request.
  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(
      () => logout("Your session has expired. Please sign in again."),
      Math.max(0, session.exp * 1000 - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [session, logout]);

  const value = useMemo(() => ({ session, notice, login, logout }), [session, notice, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** The current session; only for components rendered behind the login guard. */
export function useSession(): Session {
  const { session } = useAuth();
  if (!session) throw new Error("No session");
  return session;
}
