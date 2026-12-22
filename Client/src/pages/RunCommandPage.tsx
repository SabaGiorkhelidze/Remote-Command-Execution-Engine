import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { Api } from "../api/endpoints";
import { ApiError, describeError } from "../api/client";
import type { ExecuteResult, HistoryItem } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { ActivePill, ErrorBanner, formatWhen, Notice, ResultText, resultLabel, Segmented } from "../components/ui";

interface ServerChoice {
  id: number;
  name: string;
  host: string;
  isActive: boolean;
  /** Only admins see these (GET /api/servers). */
  sshUser?: string;
  port?: number;
}

interface Outcome {
  command: string;
  serverName: string;
  at: Date;
  result?: ExecuteResult;
  /** The API refused the request (403, 400, 404, network…): nothing ran. */
  refused?: string;
}

/** Commands offered as one-click fills; each matches the operator allow-list as written (or once completed). */
const QUICK = ["uptime", "df -h", "free -m", "whoami", "ls -la", "systemctl status "];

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
  const isAdmin = session.role === "admin";
  const input = useRef<HTMLInputElement>(null);

  const [servers, setServers] = useState<ServerChoice[] | null>(null);
  const [serverId, setServerId] = useState<number | null>(null);
  const [command, setCommand] = useState("");
  const [running, setRunning] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [recent, setRecent] = useState<HistoryItem[] | null>(null);
  const [lastRuns, setLastRuns] = useState<Record<number, HistoryItem | null>>({});
  const [patterns, setPatterns] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Commands run in this tab, newest last; ArrowUp / ArrowDown walk through them.
  const typed = useRef<string[]>([]);
  const cursor = useRef<number | null>(null);

  const loadRecent = useCallback(() => {
    Api.history({ page: 1, limit: 7 })
      .then(({ history }) => setRecent(history))
      .catch(() => setRecent([]));
  }, []);

  const loadLastRun = useCallback((id: number) => {
    Api.history({ page: 1, limit: 1, serverId: id })
      .then(({ history }) => setLastRuns((all) => ({ ...all, [id]: history[0] ?? null })))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const request: Promise<ServerChoice[]> = isAdmin
      ? Api.servers().then(({ servers }) => servers)
      : Api.activeServers().then(({ servers }) => servers.map((s) => ({ ...s, isActive: true })));
    request
      .then((list) => {
        const sorted = [...list].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name));
        setServers(sorted);
        setServerId(sorted.find((s) => s.isActive)?.id ?? null);
        sorted.forEach((s) => loadLastRun(s.id));
      })
      .catch((err) => setError(describeError(err)));
    loadRecent();
    if (session.role === "operator") {
      Api.allowedCommands()
        .then(({ patterns }) => setPatterns(patterns))
        .catch(() => setPatterns([]));
    }
  }, [isAdmin, session.role, loadRecent, loadLastRun]);

  const server = servers?.find((s) => s.id === serverId) ?? null;
  const activeServers = servers?.filter((s) => s.isActive) ?? [];

  async function run(event?: FormEvent) {
    event?.preventDefault();
    const text = command.trim();
    if (!server || !text || running) return;
    setRunning(true);
    typed.current = [...typed.current.filter((c) => c !== text), text].slice(-50);
    cursor.current = null;
    const base = { command: text, serverName: server.name, at: new Date() };
    try {
      setOutcome({ ...base, result: await Api.execute(server.id, text) });
    } catch (err) {
      const failed = resultFromError(err);
      setOutcome(failed ? { ...base, result: failed } : { ...base, refused: describeError(err) });
    } finally {
      setRunning(false);
      loadRecent();
      loadLastRun(server.id);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const list = typed.current;
    if (!list.length || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    let index = cursor.current ?? list.length;
    index = event.key === "ArrowUp" ? Math.max(0, index - 1) : index + 1;
    if (index >= list.length) {
      cursor.current = null;
      setCommand("");
    } else {
      cursor.current = index;
      setCommand(list[index]);
    }
  }

  function fill(text: string, id?: number) {
    setCommand(text);
    if (id !== undefined && servers?.some((s) => s.id === id && s.isActive)) setServerId(id);
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.setSelectionRange(text.length, text.length);
    });
  }

  return (
    <>
      <header className="page-header">
        <h1>Run command</h1>
        {servers && servers.length > 0 && servers.length <= 5 && (
          <Segmented
            label="Server"
            className="seg-lg"
            value={String(serverId ?? "")}
            onChange={(v) => setServerId(Number(v))}
            options={servers.map((s) => ({
              value: String(s.id),
              disabled: !s.isActive,
              title: s.isActive ? s.host : "Inactive: commands can't run here",
              label: (
                <>
                  <span className={`dot ${s.isActive ? "" : "dot-off"}`} />
                  {s.name}
                </>
              ),
            }))}
          />
        )}
        {servers && servers.length > 5 && (
          <select aria-label="Server" value={serverId ?? ""} onChange={(e) => setServerId(Number(e.target.value))}>
            {servers.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.isActive}>
                {s.name} · {s.host}
                {s.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        )}
      </header>

      <ErrorBanner message={error} />
      {servers && activeServers.length === 0 && (
        <Notice>
          No active servers yet.{" "}
          {isAdmin ? (
            <>
              Add one on the <Link to="/servers">Servers</Link> page.
            </>
          ) : (
            "An admin can add one on the Servers page."
          )}
        </Notice>
      )}

      <div className="run-grid">
        <section className="terminal-panel" aria-label="Terminal">
          <form className="prompt" onSubmit={run}>
            <span className="prompt-who" title={server ? `${server.name} (${server.host})` : undefined}>
              {session.username}@{server?.name ?? "no-server"}
            </span>
            <span className="prompt-sigil" aria-hidden="true">
              $
            </span>
            <input
              ref={input}
              aria-label="Command"
              placeholder={server ? "type a command" : "no active server"}
              value={command}
              onChange={(e) => {
                setCommand(e.target.value);
                cursor.current = null;
              }}
              onKeyDown={onKeyDown}
              disabled={!server}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              autoFocus
            />
            <button className="btn btn-primary" disabled={running || !server || command.trim() === ""}>
              {running ? "Running…" : "Run ⏎"}
            </button>
          </form>

          <Output outcome={outcome} running={running} />

          <div className="quick">
            <span className="quick-label">Quick</span>
            {QUICK.map((q) => (
              <button key={q} type="button" className="chip" disabled={!server} onClick={() => fill(q)}>
                {q.trim()}
              </button>
            ))}
          </div>
          {patterns.length > 0 && (
            <details className="allow">
              <summary>What can operators run?</summary>
              <ul>
                {patterns.map((p) => (
                  <li key={p}>
                    <code>{p}</code>
                  </li>
                ))}
              </ul>
              <p>Shell operators (; &amp; | ` $ &lt; &gt;) and “..” in paths are refused.</p>
            </details>
          )}
        </section>

        <section className="panel recent" aria-label="Recent runs">
          <div className="panel-head">
            <h2>Recent runs</h2>
            <Link to="/history" className="link-btn">
              All history →
            </Link>
          </div>
          <div className="table-scroll">
            <table className="t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "58%" }}>
                    Command
                  </th>
                  <th scope="col">Result</th>
                  <th scope="col" className="num">
                    Time
                  </th>
                </tr>
              </thead>
              <tbody>
                {recent?.map((r) => (
                  <tr key={r.id} className="clickable" title="Use this command again" onClick={() => fill(r.command, r.server.id)}>
                    <td>
                      <div className="mono">{r.command}</div>
                      <div className="sub">
                        {r.server.name} · {r.user.username}
                        {r.truncated ? " · truncated" : ""}
                      </div>
                    </td>
                    <td>
                      <ResultText run={r} />
                    </td>
                    <td className="num mono muted" style={{ fontSize: 12 }}>
                      {formatWhen(r.startedAt, false)}
                    </td>
                  </tr>
                ))}
                {recent?.length === 0 && (
                  <tr>
                    <td colSpan={3} className="empty">
                      Nothing has been run yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {servers && servers.length > 0 && (
        <section className="stack" aria-label="Servers">
          <h2>Servers</h2>
          <div className="server-cards">
            {servers.map((s) => {
              const last = lastRuns[s.id];
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`server-card ${s.isActive ? "" : "off"} ${s.id === serverId ? "current" : ""}`}
                  disabled={!s.isActive}
                  aria-pressed={s.id === serverId}
                  onClick={() => setServerId(s.id)}
                >
                  <span className="server-card-top">
                    <span className="server-name">{s.name}</span>
                    <ActivePill active={s.isActive} />
                  </span>
                  <span className="server-addr">
                    {s.sshUser ? `${s.sshUser}@${s.host}:${s.port}` : s.host}
                  </span>
                  <span className="server-note">
                    {last === undefined ? (
                      "\u00a0"
                    ) : last === null ? (
                      <span className="muted">No runs yet</span>
                    ) : (
                      <span>
                        Last run <span className="mono">{last.command}</span> at {formatWhen(last.startedAt, false)}
                        {!last.success && (
                          <>
                            {" · "}
                            <span className="fail">{resultLabel(last)}</span>
                          </>
                        )}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

function Output({ outcome, running }: { outcome: Outcome | null; running: boolean }) {
  if (running) {
    return (
      <pre className="out out-empty" aria-live="polite">
        running<span className="cursor" />
      </pre>
    );
  }
  if (!outcome) {
    return <pre className="out out-empty">Output appears here. Press Enter to run, ↑ for previous commands.</pre>;
  }

  const time = outcome.at.toLocaleTimeString(undefined, { hour12: false });
  if (outcome.refused) {
    return (
      <>
        <div className="out-meta">
          <span className="fail">✗ not run</span>
          <span>{time}</span>
        </div>
        <pre className="out out-err" role="alert">
          {outcome.refused}
        </pre>
      </>
    );
  }

  const r = outcome.result!;
  const ok = r.success;
  const stdout = r.stdout ?? "";
  const stderr = r.stderr ?? "";
  return (
    <div aria-live="polite">
      <div className="out-meta">
        <span className={ok ? "ok" : "fail"}>
          {ok ? "✓" : "✗"} {r.exitCode !== null ? `exit ${r.exitCode}` : "could not run"}
        </span>
        <span>{r.durationMs} ms</span>
        <span>{time}</span>
        {r.truncated && <span className="pill pill-warn">output truncated</span>}
        <span className="push">{r.error ? "error" : stderr && !stdout ? "stderr" : "stdout"}</span>
      </div>
      {r.error && <pre className="out out-err">{r.error}</pre>}
      {!r.error && (
        <pre className="out">
          {stdout}
          {stderr && <span className="out-err">{stdout && !stdout.endsWith("\n") ? "\n" : ""}{stderr}</span>}
          {!stdout && !stderr && <span className="muted">(no output)</span>}
        </pre>
      )}
    </div>
  );
}
