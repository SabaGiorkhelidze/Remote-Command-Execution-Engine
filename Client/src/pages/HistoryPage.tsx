import { Fragment, useEffect, useState } from "react";
import { Api } from "../api/endpoints";
import { describeError } from "../api/client";
import type { HistoryFilters, HistoryPage as HistoryPageData, ServerOption, UserOption } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Badge, ErrorBanner, Field, formatLocal, LOCAL_TIME_ZONE, PageHeader } from "../components/ui";

interface FormState {
  serverId: string;
  userId: string;
  success: "" | "true" | "false";
  /** datetime-local values, in the browser's time zone */
  from: string;
  to: string;
}

const EMPTY: FormState = { serverId: "", userId: "", success: "", from: "", to: "" };

/** datetime-local (local time) -> ISO UTC for the API. */
function toIso(local: string): string | undefined {
  return local ? new Date(local).toISOString() : undefined;
}

export function HistoryPage() {
  const session = useSession();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<HistoryPageData | null>(null);
  const [servers, setServers] = useState<(ServerOption & { isActive?: boolean })[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Admins also see inactive servers (old rows reference them).
    const serverList = session.role === "admin" ? Api.servers() : Api.activeServers();
    serverList.then(({ servers }) => setServers(servers)).catch(() => setServers([]));
    Api.userOptions()
      .then(({ users }) => setUsers(users))
      .catch(() => setUsers([]));
  }, [session.role]);

  useEffect(() => {
    const filters: HistoryFilters = {
      page,
      limit,
      serverId: form.serverId ? Number(form.serverId) : undefined,
      userId: form.userId ? Number(form.userId) : undefined,
      success: form.success === "" ? undefined : form.success === "true",
      from: toIso(form.from),
      to: toIso(form.to),
    };
    let cancelled = false;
    setLoading(true);
    Api.history(filters)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError(null);
        }
      })
      .catch((err) => !cancelled && setError(describeError(err)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [form, page, limit]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setPage(1);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <>
      <PageHeader title="History" subtitle={`Audit log, newest first. Times are shown in your time zone (${LOCAL_TIME_ZONE}).`} />

      <div className="card filters">
        <Field label="Server">
          <select value={form.serverId} onChange={(e) => update("serverId", e.target.value)}>
            <option value="">All servers</option>
            {servers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.isActive === false ? " (inactive)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label="User">
          <select value={form.userId} onChange={(e) => update("userId", e.target.value)}>
            <option value="">All users</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.username}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Result">
          <select value={form.success} onChange={(e) => update("success", e.target.value as FormState["success"])}>
            <option value="">Any</option>
            <option value="true">Success</option>
            <option value="false">Failed</option>
          </select>
        </Field>
        <Field label="From">
          <input type="datetime-local" value={form.from} onChange={(e) => update("from", e.target.value)} />
        </Field>
        <Field label="To">
          <input type="datetime-local" value={form.to} onChange={(e) => update("to", e.target.value)} />
        </Field>
        <button
          className="btn btn-ghost filters-reset"
          onClick={() => {
            setForm(EMPTY);
            setPage(1);
          }}
        >
          Reset
        </button>
      </div>

      <ErrorBanner message={error} />

      <div className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th>Started</th>
              <th>User</th>
              <th>Server</th>
              <th>Command</th>
              <th>Result</th>
              <th className="num">Exit</th>
              <th className="num">Duration</th>
            </tr>
          </thead>
          <tbody>
            {data?.history.map((row) => (
              <Fragment key={row.id}>
                <tr
                  className={`clickable ${expanded === row.id ? "selected" : ""}`}
                  onClick={() => setExpanded(expanded === row.id ? null : row.id)}
                  title="Click to show the full output"
                >
                  <td className="nowrap">{formatLocal(row.startedAt)}</td>
                  <td>{row.user.username}</td>
                  <td>
                    {row.server.name} <span className="muted">{row.server.host}</span>
                  </td>
                  <td className="mono cmd-cell">{row.command}</td>
                  <td className="nowrap">
                    {row.success ? <Badge tone="ok">success</Badge> : <Badge tone="fail">failed</Badge>}{" "}
                    {row.truncated && <Badge tone="warn">truncated</Badge>}
                  </td>
                  <td className="num">{row.exitCode ?? "—"}</td>
                  <td className="num nowrap">{row.durationMs} ms</td>
                </tr>
                {expanded === row.id && (
                  <tr className="expanded-row">
                    <td colSpan={7}>
                      <div className="stream-label">{row.success ? "stdout" : "stderr / error"}</div>
                      <pre className={`terminal ${row.success ? "" : "terminal-error"}`}>{row.output || "(no output)"}</pre>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
            {data && data.history.length === 0 && (
              <tr>
                <td colSpan={7} className="empty">
                  No entries match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="pager">
          <span className="muted">
            {data ? `${data.total} entr${data.total === 1 ? "y" : "ies"} · page ${data.page} of ${pages}` : loading ? "Loading…" : ""}
          </span>
          <span className="spacer" />
          <label className="inline-field">
            Rows
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
            >
              {[20, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <button className="btn btn-ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            ← Prev
          </button>
          <button className="btn btn-ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next →
          </button>
        </div>
      </div>
    </>
  );
}
