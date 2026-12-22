import { useEffect, useState, type FormEvent } from "react";
import { Api } from "../api/endpoints";
import { ApiError, describeError } from "../api/client";
import type { ExecuteResult, ServerOption } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Badge, ErrorBanner, Field, Notice, PageHeader } from "../components/ui";

/** A 500 from execute still carries a result when the command ran or could not run. */
function resultFromError(error: unknown): ExecuteResult | null {
  if (error instanceof ApiError && error.status === 500 && error.body && typeof error.body === "object") {
    const body = error.body as Partial<ExecuteResult>;
    if (body.success === false && "exitCode" in body && typeof body.durationMs === "number") {
      return body as ExecuteResult;
    }
  }
  return null;
}

export function RunCommandPage() {
  const session = useSession();
  const [servers, setServers] = useState<ServerOption[] | null>(null);
  const [serverId, setServerId] = useState<number | "">("");
  const [command, setCommand] = useState("");
  const [patterns, setPatterns] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<(ExecuteResult & { command: string }) | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Api.activeServers()
      .then(({ servers }) => {
        setServers(servers);
        if (servers.length > 0) setServerId(servers[0].id);
      })
      .catch((err) => setError(describeError(err)));
    if (session.role === "operator") {
      Api.allowedCommands()
        .then(({ patterns }) => setPatterns(patterns))
        .catch(() => setPatterns([]));
    }
  }, [session.role]);

  async function run(event: FormEvent) {
    event.preventDefault();
    if (serverId === "") return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult({ ...(await Api.execute(serverId, command)), command });
    } catch (err) {
      const failed = resultFromError(err);
      if (failed) setResult({ ...failed, command });
      else setError(describeError(err));
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <PageHeader title="Run command" subtitle="Runs over SSH on the selected server. Every run is written to the audit log." />

      <form className="card run-form" onSubmit={run}>
        <Field label="Server">
          <select value={serverId} onChange={(e) => setServerId(Number(e.target.value))} disabled={!servers?.length}>
            {servers?.length === 0 && <option value="">No active servers</option>}
            {servers?.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.host})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Command">
          <input
            className="mono"
            placeholder={session.role === "operator" ? "e.g. df -h" : "e.g. uptime"}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            spellCheck={false}
            autoComplete="off"
          />
        </Field>
        <button className="btn btn-primary run-btn" disabled={running || serverId === "" || command.trim() === ""}>
          {running ? "Running…" : "Run"}
        </button>
      </form>

      {servers?.length === 0 && <Notice>No active servers yet. An admin can add one on the Servers page.</Notice>}

      {session.role === "operator" && patterns.length > 0 && (
        <div className="card hint">
          <div className="hint-title">Operators can run commands matching:</div>
          <div className="chips">
            {patterns.map((p) => (
              <code key={p} className="chip">
                {p}
              </code>
            ))}
          </div>
          <div className="field-hint">Shell operators (; &amp; | ` $ &lt; &gt;) and “..” in paths are refused.</div>
        </div>
      )}

      <ErrorBanner message={error} />

      {result && (
        <section className="card result">
          <div className="result-meta">
            {result.success ? <Badge tone="ok">success</Badge> : <Badge tone="fail">failed</Badge>}
            <span className="mono">$ {result.command}</span>
            <span className="spacer" />
            <span className="meta">
              exit code <strong>{result.exitCode ?? "—"}</strong>
            </span>
            <span className="meta">
              <strong>{result.durationMs}</strong> ms
            </span>
            {result.truncated && <Badge tone="warn">truncated</Badge>}
          </div>
          {result.error && (
            <>
              <div className="stream-label">error</div>
              <pre className="terminal terminal-error">{result.error}</pre>
            </>
          )}
          {result.stdout !== undefined && (
            <>
              <div className="stream-label">stdout</div>
              <pre className="terminal">{result.stdout || "(no output)"}</pre>
            </>
          )}
          {result.stderr !== undefined && !result.error && (
            <>
              <div className="stream-label">stderr</div>
              <pre className="terminal terminal-error">{result.stderr || "(empty)"}</pre>
            </>
          )}
        </section>
      )}
    </>
  );
}
