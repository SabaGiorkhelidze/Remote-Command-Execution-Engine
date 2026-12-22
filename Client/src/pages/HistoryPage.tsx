import { useEffect, useState, type KeyboardEvent } from "react";
import { Api } from "../api/endpoints";
import { describeError } from "../api/client";
import type { HistoryFilters, HistoryItem, HistoryPage as HistoryPageData, ServerOption, UserOption } from "../api/types";
import { useSession } from "../auth/AuthContext";
import {
  ErrorBanner,
  formatLocal,
  formatUtc,
  formatWhen,
  LOCAL_TIME_ZONE,
  PageHeader,
  ResultText,
  resultLabel,
  Segmented,
} from "../components/ui";

type ResultFilter = "" | "true" | "false";

interface FormState {
  serverId: string;
  userId: string;
  success: ResultFilter;
  /** datetime-local values, in the browser's time zone */
  from: string;
  to: string;
}

const EMPTY: FormState = { serverId: "", userId: "", success: "", from: "", to: "" };
const PAGE_SIZES = [20, 50, 100];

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
  const [selectedId, setSelectedId] = useState<number | null>(null);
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
        if (cancelled) return;
        setData(result);
        setError(null);
        setSelectedId((current) =>
          result.history.some((h) => h.id === current) ? current : (result.history[0]?.id ?? null)
        );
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
  const selected = data?.history.find((h) => h.id === selectedId) ?? null;
  const filtered = JSON.stringify(form) !== JSON.stringify(EMPTY);
  const rows = data?.history ?? [];

  function onRowKey(event: KeyboardEvent, index: number) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = rows[index + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    setSelectedId(next.id);
    (event.currentTarget.parentElement?.children[index + (event.key === "ArrowDown" ? 1 : -1)] as HTMLElement)?.focus();
  }

  return (
    <>
      <PageHeader title="History" subtitle={`Every run, newest first. Times in ${LOCAL_TIME_ZONE}.`} />

      <div className="toolbar toolbar-panel" role="search">
        <select aria-label="Server" value={form.serverId} onChange={(e) => update("serverId", e.target.value)}>
          <option value="">All servers</option>
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.isActive === false ? " (inactive)" : ""}
            </option>
          ))}
        </select>
        <select aria-label="User" value={form.userId} onChange={(e) => update("userId", e.target.value)}>
          <option value="">All users</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.username}
            </option>
          ))}
        </select>
        <Segmented<ResultFilter>
          label="Result"
          className="seg-on-bg"
          value={form.success}
          onChange={(v) => update("success", v)}
          options={[
            { value: "", label: "All" },
            { value: "true", label: "Succeeded" },
            { value: "false", label: "Failed" },
          ]}
        />
        <label className="inline-label">
          From
          <input type="datetime-local" value={form.from} onChange={(e) => update("from", e.target.value)} />
        </label>
        <label className="inline-label">
          To
          <input type="datetime-local" value={form.to} onChange={(e) => update("to", e.target.value)} />
        </label>
        <span className="spacer" />
        {filtered && (
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              setForm(EMPTY);
              setPage(1);
            }}
          >
            Clear filters
          </button>
        )}
      </div>

      <ErrorBanner message={error} />

      <div className="split">
        <section className="panel split-main" aria-label="Runs" aria-busy={loading}>
          <div className="table-scroll">
            <table className="t">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Command</th>
                  <th scope="col">Server</th>
                  <th scope="col">User</th>
                  <th scope="col">Result</th>
                  <th scope="col" className="num">
                    Took
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    aria-selected={row.id === selectedId}
                    className={`clickable ${row.id === selectedId ? "selected" : ""}`}
                    onClick={() => setSelectedId(row.id)}
                    onKeyDown={(e) => onRowKey(e, index)}
                  >
                    <td className="time">{formatWhen(row.startedAt)}</td>
                    <td className="cmd">{row.command}</td>
                    <td>{row.server.name}</td>
                    <td>{row.user.username}</td>
                    <td>
                      <ResultText run={row} />
                      {row.truncated && <span className="muted"> · truncated</span>}
                    </td>
                    <td className="num mono nowrap" style={{ fontSize: 12.5 }}>
                      {row.durationMs} ms
                    </td>
                  </tr>
                ))}
                {data && rows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="empty">
                      {filtered ? "No runs match these filters." : "Nothing has been run yet."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>
              {data
                ? `${data.total} run${data.total === 1 ? "" : "s"} · page ${data.page} of ${pages}`
                : loading
                  ? "Loading…"
                  : ""}
            </span>
            <span className="spacer" />
            <label className="inline-label">
              Rows
              <select
                value={limit}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
              >
                {PAGE_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-xs" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button
              type="button"
              className="btn btn-xs"
              disabled={page >= pages || loading}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </section>

        <aside className="panel split-side detail" aria-label="Run details">
          {selected ? <RunDetail run={selected} /> : <div className="detail-empty">Select a run to see its output.</div>}
        </aside>
      </div>
    </>
  );
}

function RunDetail({ run }: { run: HistoryItem }) {
  return (
    <>
      <div className="detail-body">
        <div className="detail-top">
          <span>Run #{run.id}</span>
          <span className={`pill ${run.success ? "pill-ok" : "pill-fail"}`}>
            {run.success ? "succeeded" : "failed"} · {resultLabel(run)}
          </span>
        </div>
        <div className="detail-cmd">{run.command}</div>
        <dl className="kv">
          <dt>Server</dt>
          <dd>
            {run.server.name} <span className="muted">· {run.server.host}</span>
          </dd>
          <dt>User</dt>
          <dd>{run.user.username}</dd>
          <dt>Started</dt>
          <dd>
            {formatLocal(run.startedAt)} <span className="muted">· {formatUtc(run.startedAt)}</span>
          </dd>
          <dt>Took</dt>
          <dd>{run.durationMs} ms</dd>
          {run.truncated && (
            <>
              <dt>Output</dt>
              <dd>
                <span className="pill pill-warn">truncated</span>
              </dd>
            </>
          )}
        </dl>
      </div>
      <div className="detail-out">
        <div className="mono muted" style={{ fontSize: 11 }}>
          {run.success ? "output" : "stderr / error"}
        </div>
        <pre className={run.success ? "" : "out-err"}>{run.output || "(no output)"}</pre>
      </div>
    </>
  );
}
