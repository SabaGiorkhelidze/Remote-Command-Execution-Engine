import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Api } from "../api/endpoints";
import { describeError } from "../api/client";
import type { ContainerInspect, ContainerSummary } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { CollapseIcon, ExpandIcon, RefreshIcon, SearchIcon } from "../components/icons";
import { Modal } from "../components/Modal";
import { useToast } from "../components/Toast";
import { ErrorBanner, Field, formatLocal, LOCAL_TIME_ZONE, PageHeader } from "../components/ui";

const TAIL_SIZES = [50, 100, 500, 1000, 5000, 10000];
const FOLLOW_EVERY_MS = 3000;

function containerName(c: ContainerSummary): string {
  return (c.names?.[0] ?? c.id.slice(0, 12)).replace(/^\//, "");
}

/** Long digests make the table unreadable: keep the name, shorten the digest (full value in the tooltip). */
function ImageName({ image }: { image: string }) {
  const pinned = /^(.*)@sha256:([0-9a-f]{12})[0-9a-f]+$/.exec(image);
  if (pinned) {
    return (
      <span title={image}>
        {pinned[1]}
        <span className="muted">@{pinned[2]}…</span>
      </span>
    );
  }
  const bare = /^sha256:([0-9a-f]{12})[0-9a-f]+$/.exec(image);
  if (bare) return <span title={image} className="muted">sha256:{bare[1]}…</span>;
  return <span title={image}>{image}</span>;
}

function hostIp(ip: string | undefined): string {
  return ip && ip !== "0.0.0.0" && ip !== "::" ? `${ip}:` : "";
}

function formatPorts(c: ContainerSummary): string {
  const ports = (c.ports ?? [])
    .map((p) => (p.PublicPort ? `${hostIp(p.IP)}${p.PublicPort} → ${p.PrivatePort}/${p.Type}` : `${p.PrivatePort}/${p.Type}`))
    .filter((v, i, all) => all.indexOf(v) === i);
  return ports.join(", ") || "—";
}

function inspectPorts(info: ContainerInspect): string {
  const ports = Object.entries(info.NetworkSettings?.Ports ?? {}).map(([port, bindings]) =>
    bindings?.length ? `${bindings[0].HostPort} → ${port}` : port
  );
  return ports.filter((v, i, all) => all.indexOf(v) === i).join(", ") || "—";
}

function stateClass(state: string): string {
  if (state === "running") return "status-ok";
  if (state === "exited" || state === "dead") return "status-fail";
  return "status-off";
}

function dotClass(state: string): string {
  if (state === "running") return "dot";
  if (state === "exited" || state === "dead") return "dot dot-fail";
  if (state === "restarting" || state === "paused") return "dot dot-wait";
  return "dot dot-off";
}

interface LogLine {
  time: string;
  text: string;
}

/** Docker prefixes each line with an RFC 3339 timestamp (nanoseconds, UTC); show it as local time. */
function parseLine(raw: string): LogLine {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z ?(.*)$/.exec(raw);
  if (!match) return { time: "", text: raw };
  const date = new Date(`${match[1]}.${(match[2] ?? "0").padEnd(3, "0").slice(0, 3)}Z`);
  if (Number.isNaN(date.getTime())) return { time: "", text: raw };
  const time = `${date.toLocaleTimeString(undefined, { hour12: false })}.${String(date.getMilliseconds()).padStart(3, "0")}`;
  return { time, text: match[3] };
}

function highlight(text: string, needle: string): ReactNode {
  if (!needle) return text;
  const parts: ReactNode[] = [];
  const lower = text.toLowerCase();
  let from = 0;
  let at = lower.indexOf(needle, from);
  while (at !== -1) {
    parts.push(text.slice(from, at), <mark key={at}>{text.slice(at, at + needle.length)}</mark>);
    from = at + needle.length;
    at = lower.indexOf(needle, from);
  }
  parts.push(text.slice(from));
  return parts;
}

export function DockerPage() {
  const session = useSession();
  const toast = useToast();
  const canOperate = session.role === "operator" || session.role === "admin";

  const [containers, setContainers] = useState<ContainerSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState<ContainerInspect | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const loadContainers = useCallback((select?: string) => {
    setRefreshing(true);
    return Api.containers()
      .then(({ listOfContainers }) => {
        setContainers(listOfContainers);
        setError(null);
        setSelectedId((current) => {
          const wanted = select ?? current;
          if (wanted && listOfContainers.some((c) => c.id === wanted || c.id.startsWith(wanted))) {
            return listOfContainers.find((c) => c.id === wanted || c.id.startsWith(wanted))!.id;
          }
          return (listOfContainers.find((c) => c.state === "running") ?? listOfContainers[0])?.id ?? null;
        });
      })
      .catch((err) => setError(describeError(err)))
      .finally(() => setRefreshing(false));
  }, []);

  useEffect(() => {
    void loadContainers();
  }, [loadContainers]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    setDetails(null);
    Api.container(selectedId)
      .then(({ containerInfo }) => !cancelled && setDetails(containerInfo))
      .catch((err) => !cancelled && setError(describeError(err)));
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  // Keep the selected container visible inside the scrolling list.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>("tr.selected")?.scrollIntoView({ block: "nearest" });
  }, [selectedId, containers]);

  const selected = containers?.find((c) => c.id === selectedId) ?? null;
  const running = containers?.filter((c) => c.state === "running").length ?? 0;

  return (
    <>
      <PageHeader
        title="Docker"
        subtitle={
          containers
            ? `${containers.length} container${containers.length === 1 ? "" : "s"} on the API host's daemon · ${running} running`
            : "Containers on the API host's Docker daemon"
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => void loadContainers()} disabled={refreshing}>
              <RefreshIcon />
              Refresh
            </button>
            {canOperate && (
              <button type="button" className="btn btn-primary" onClick={() => setStarting(true)}>
                Start container
              </button>
            )}
          </>
        }
      />
      <ErrorBanner message={error} />

      <section className="panel" aria-label="Containers">
        <div className="table-scroll containers-scroll" ref={list}>
          <table className="t">
            <thead>
              <tr>
                <th scope="col" style={{ width: "22%" }}>
                  Name
                </th>
                <th scope="col" style={{ width: "34%" }}>
                  Image
                </th>
                <th scope="col" style={{ width: "18%" }}>
                  State
                </th>
                <th scope="col">Ports</th>
              </tr>
            </thead>
            <tbody>
              {containers?.map((c) => (
                <tr
                  key={c.id}
                  tabIndex={0}
                  aria-selected={c.id === selectedId}
                  className={`clickable ${c.id === selectedId ? "selected" : ""}`}
                  onClick={() => setSelectedId(c.id)}
                  onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelectedId(c.id))}
                >
                  <td className="c-name">{containerName(c)}</td>
                  <td className="c-mono">
                    <ImageName image={c.image} />
                  </td>
                  <td className="nowrap">
                    <span className={`status ${stateClass(c.state)}`}>
                      <span className={dotClass(c.state)} />
                      {c.state}
                    </span>
                    <span className="muted" style={{ fontSize: 12, marginLeft: 10 }}>
                      {c.status.charAt(0).toLowerCase() + c.status.slice(1)}
                    </span>
                  </td>
                  <td className="c-mono c-ports">{formatPorts(c)}</td>
                </tr>
              ))}
              {containers?.length === 0 && (
                <tr>
                  <td colSpan={4} className="empty">
                    No containers on this daemon.
                  </td>
                </tr>
              )}
              {!containers && !error && (
                <tr>
                  <td colSpan={4} className="empty">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <LogPanel key={selected.id} container={selected} details={details} canRead={canOperate} />
      )}

      {starting && (
        <StartContainerModal
          onClose={() => setStarting(false)}
          onStarted={(message, id) => {
            setStarting(false);
            toast(message);
            void loadContainers(id);
          }}
        />
      )}
    </>
  );
}

function LogPanel({
  container,
  details,
  canRead,
}: {
  container: ContainerSummary;
  details: ContainerInspect | null;
  canRead: boolean;
}) {
  const [tail, setTail] = useState(100);
  const [lines, setLines] = useState<string[] | null>(null);
  const [filter, setFilter] = useState("");
  const [wrap, setWrap] = useState(false);
  const [follow, setFollow] = useState(container.state === "running");
  const [fullscreen, setFullscreen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pre = useRef<HTMLPreElement>(null);
  const stickToBottom = useRef(true);
  const keepTop = useRef<number | null>(null);

  const load = useCallback(() => {
    if (!canRead) return Promise.resolve();
    return Api.containerLogs(container.id, tail)
      .then(({ logs }) => {
        setLines(logs);
        setError(null);
      })
      .catch((err) => setError(describeError(err)));
  }, [canRead, container.id, tail]);

  useEffect(() => {
    void load();
  }, [load]);

  // Follow = poll the API (the logs endpoint is a snapshot, not a stream); pause while the tab is hidden.
  useEffect(() => {
    if (!follow || !canRead) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, FOLLOW_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [follow, canRead, load]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFullscreen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [fullscreen]);

  const needle = filter.trim().toLowerCase();
  const parsed = useMemo(() => (lines ?? []).map(parseLine), [lines]);
  const shown = useMemo(
    () => (needle ? parsed.filter((l) => l.text.toLowerCase().includes(needle)) : parsed),
    [parsed, needle]
  );

  // Keep the newest line in view, unless the reader scrolled up or asked for earlier lines.
  useLayoutEffect(() => {
    const el = pre.current;
    if (!el) return;
    if (keepTop.current !== null) {
      el.scrollTop = el.scrollHeight - keepTop.current;
      keepTop.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [shown, fullscreen, wrap]);

  const nextTail = TAIL_SIZES.find((n) => n > tail);
  const mayHaveMore = lines !== null && lines.length >= tail && nextTail !== undefined;

  return (
    <section className={`logs ${fullscreen ? "fullscreen" : ""}`} aria-label={`Logs of ${containerName(container)}`}>
      <div className="logs-head">
        <h2>
          <span className={dotClass(container.state)} />
          {containerName(container)} <small>logs</small>
        </h2>
        {canRead && (
          <div className="logs-tools">
            <label className="search">
              <SearchIcon />
              <input
                placeholder="Filter lines"
                aria-label="Filter lines"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="inline-label" style={{ fontSize: 14 }}>
              Last
              <select value={tail} onChange={(e) => setTail(Number(e.target.value))} aria-label="Number of lines">
                {TAIL_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn btn-ghost" aria-pressed={wrap} onClick={() => setWrap((w) => !w)}>
              Wrap lines
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={follow}
              title={`Refresh every ${FOLLOW_EVERY_MS / 1000} s`}
              onClick={() => {
                setFollow((f) => !f);
                stickToBottom.current = true;
              }}
            >
              <span className={follow ? "dot dot-wait" : "dot dot-off"} />
              {follow ? "Following" : "Follow"}
            </button>
            {!follow && (
              <button type="button" className="btn btn-ghost icon-btn" aria-label="Reload logs" title="Reload logs" onClick={() => void load()}>
                <RefreshIcon />
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost icon-btn"
              aria-label={fullscreen ? "Exit full screen" : "Full screen"}
              title={fullscreen ? "Exit full screen (Esc)" : "Full screen"}
              onClick={() => setFullscreen((f) => !f)}
            >
              {fullscreen ? <CollapseIcon /> : <ExpandIcon />}
            </button>
          </div>
        )}
      </div>

      <div className="facts">
        <span>
          Image{" "}
          <b className="mono">
            <ImageName image={details?.Config?.Image ?? container.image} />
          </b>
        </span>
        <span>
          ID <b className="mono">{container.id.slice(0, 12)}</b>
        </span>
        {details?.State?.Running === false && details.State.Status === "exited" ? (
          <span>
            Exited <b>code {details.State.ExitCode} · {formatLocal(details.State.FinishedAt)}</b>
          </span>
        ) : (
          <span>
            Started <b>{details ? formatLocal(details.State?.StartedAt) : "…"}</b>
          </span>
        )}
        <span>
          Restarts <b>{details ? (details.RestartCount ?? 0) : "…"}</b>
        </span>
        <span>
          Ports <b className="mono">{details ? inspectPorts(details) : formatPorts(container)}</b>
        </span>
        {canRead && lines && (
          <span className="push">
            {needle ? `${shown.length} of ${lines.length} lines match` : `${lines.length} line${lines.length === 1 ? "" : "s"}`} ·
            stdout + stderr · {LOCAL_TIME_ZONE}
          </span>
        )}
      </div>

      {!canRead ? (
        <div className="logs-note">Container logs are available to operators and admins.</div>
      ) : (
        <>
          {error && (
            <div style={{ padding: "14px 20px 0" }}>
              <ErrorBanner message={error} />
            </div>
          )}
          {mayHaveMore && !needle && (
            <button
              type="button"
              className="earlier"
              onClick={() => {
                keepTop.current = pre.current ? pre.current.scrollHeight - pre.current.scrollTop : null;
                setTail(nextTail!);
              }}
            >
              Load earlier lines (last {nextTail})
            </button>
          )}
          <pre
            ref={pre}
            className={`log ${wrap ? "wrap" : ""}`}
            tabIndex={0}
            aria-label="Log output"
            onScroll={(e) => {
              const el = e.currentTarget;
              stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
          >
            {lines === null && !error && <span className="muted">Loading…</span>}
            {lines !== null && lines.length === 0 && <span className="muted">(no log output)</span>}
            {lines !== null && lines.length > 0 && shown.length === 0 && <span className="muted">No line contains “{filter.trim()}”.</span>}
            {shown.map((line, i) => (
              <span key={i}>
                {line.time && <span className="ts">{line.time}</span>}
                {line.time ? "   " : ""}
                {highlight(line.text, needle)}
                {"\n"}
              </span>
            ))}
          </pre>
        </>
      )}
    </section>
  );
}

function StartContainerModal({ onClose, onStarted }: { onClose: () => void; onStarted: (message: string, id: string) => void }) {
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [cmd, setCmd] = useState("");
  const [containerPort, setContainerPort] = useState("");
  const [hostPort, setHostPort] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const port = containerPort.trim().includes("/") ? containerPort.trim() : `${containerPort.trim()}/tcp`;
      const result = await Api.startContainer({
        container: name.trim(),
        image: image.trim(),
        cmd: cmd.trim() ? cmd.trim().split(/\s+/) : undefined,
        ports: containerPort.trim() && hostPort.trim() ? { [port]: hostPort.trim() } : undefined,
      });
      onStarted(`${name.trim()} started (${result.id.slice(0, 12)}).`, result.id);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Start a container" onClose={onClose} wide>
      <form className="stack" onSubmit={submit} autoComplete="off">
        <p>Pulls the image if it is not on the host yet, then creates and starts the container.</p>
        <ErrorBanner message={error} />
        <div className="form-grid">
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="web-demo" required />
          </Field>
          <Field label="Image">
            <input className="mono" value={image} onChange={(e) => setImage(e.target.value)} placeholder="nginx:alpine" required />
          </Field>
          <div className="wide">
            <Field label="Command" optional>
              <input className="mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="sleep 3600" />
            </Field>
          </div>
          <Field label="Container port" optional hint="80 or 80/tcp">
            <input value={containerPort} onChange={(e) => setContainerPort(e.target.value)} placeholder="80" />
          </Field>
          <Field label="Host port" optional>
            <input value={hostPort} onChange={(e) => setHostPort(e.target.value)} placeholder="8080" />
          </Field>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Starting…" : "Start container"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
