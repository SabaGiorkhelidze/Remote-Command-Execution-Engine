import { useState, type FormEvent } from "react";
import { useAuth } from "../auth/AuthContext";
import { ApiError, describeError } from "../api/client";
import { ErrorBanner, Notice } from "../components/ui";

export function LoginPage() {
  const { login, notice } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(username, password);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? "Invalid username or password." : describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-story" aria-hidden="true">
        <div className="login-brand">
          <span className="brand-mark">&gt;_</span>
          Command Engine
        </div>
        <div className="login-story-body">
          <h1>Run commands on your servers. Every run is on the record.</h1>
          <p>
            Each command is written to the audit log before its output reaches you. Operators run an approved list; admins run
            anything.
          </p>
          <pre className="login-sample">
            <span className="sig">$</span> <span className="cmd">df -h</span>
            {"\n"}overlay 1007G 59G 898G 7% /{"\n"}
            <span className="ok">✓ exit 0 · 33 ms · logged</span>
          </pre>
        </div>
        <div className="login-foot">Your session ends when you close this tab.</div>
      </section>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={submit}>
          <h2>Sign in</h2>
          <p className="lead">Use the account your administrator gave you.</p>
          <label className="field">
            Username
            <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <ErrorBanner message={error} />
          {notice && !error && <Notice>{notice}</Notice>}
        </form>
      </div>
    </div>
  );
}
