import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Api } from "../api/endpoints";
import { describeError } from "../api/client";
import type { ContainerInspect, ContainerSummary } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Badge, ErrorBanner, Field, formatLocal, Notice, PageHeader } from "../components/ui";

function containerName(c: ContainerSummary): string {
  return (c.names?.[0] ?? c.id.slice(0, 12)).replace(/^\//, "");
}

function formatPorts(c: ContainerSummary): string {
  const ports = (c.ports ?? [])
    .map((p) => (p.PublicPort ? `${p.PublicPort}→${p.PrivatePort}/${p.Type}` : `${p.PrivatePort}/${p.Type}`))
    .filter((v, i, all) => all.indexOf(v) === i);
  return ports.join(", ") || "—";
}

function stateTone(state: string): "ok" | "fail" | "muted" {
  if (state === "running") return "ok";
  if (state === "exited" || state === "dead") return "fail";
  return "muted";
}

export function DockerPage() {
  const session = useSession();
  const canOperate = session.role === "operator" || session.role === "admin";

  const [containers, setContainers] = useState<ContainerSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [details, setDetails] = useState<ContainerInspect | null>(null);
  const [logs, setLogs] = useState<string[] | null>(null);
  const [tail, setTail] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [logError, setLogError] = useState<string | null>(null);

  const loadContainers = useCallback(() => {
    Api.containers()
      .then(({ listOfContainers }) => setContainers(listOfContainers))
      .catch((err) => setError(describeError(err)));
  }, []);

  const loadLogs = useCallback(
    (id: string, lines: number) => {
      if (!canOperate) return;
      setLogError(null);
      Api.containerLogs(id, lines)
        .then(({ logs }) => setLogs(logs))
        .catch((err) => {
          setLogs(null);
          setLogError(describeError(err));
        });
    },
    [canOperate]
  );

  useEffect(loadContainers, [loadContainers]);

  useEffect(() => {
    if (!selected) return;
    setDetails(null);
    setLogs(null);
    Api.container(selected)
      .then(({ containerInfo }) => setDetails(containerInfo))
      .catch((err) => setError(describeError(err)));
    loadLogs(selected, tail);
    // `tail` is deliberately not a dependency: a new value is applied with the Refresh button.
  }, [selected, loadLogs]);

  return (
    <>
      <PageHeader
        title="Docker"
        subtitle="Containers on the API host's Docker daemon."
        actions={
          <button className="btn btn-ghost" onClick={loadContainers}>
            Refresh
          </button>
        }
      />
      <ErrorBanner message={error} />

      <div className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Image</th>
              <th>State</th>
              <th>Status</th>
              <th>Ports</th>
            </tr>
          </thead>
          <tbody>
            {containers?.map((c) => (
              <tr key={c.id} className={`clickable ${selected === c.id ? "selected" : ""}`} onClick={() => setSelected(c.id)}>
                <td className="mono">{containerName(c)}</td>
                <td className="mono">{c.image}</td>
                <td>
                  <Badge tone={stateTone(c.state)}>{c.state}</Badge>
                </td>
                <td>{c.status}</td>
                <td className="mono">{formatPorts(c)}</td>
              </tr>
            ))}
            {containers?.length === 0 && (
              <tr>
                <td colSpan={5} className="empty">
                  No containers.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="grid-2">
          <section className="card">
            <h2>Details</h2>
            {details ? (
              <dl className="kv">
                <dt>Name</dt>
                <dd className="mono">{details.Name.replace(/^\//, "")}</dd>
                <dt>ID</dt>
                <dd className="mono">{details.Id.slice(0, 12)}</dd>
                <dt>Image</dt>
                <dd className="mono">{details.Config?.Image ?? "—"}</dd>
                <dt>Command</dt>
                <dd className="mono">{details.Config?.Cmd?.join(" ") || "—"}</dd>
                <dt>Status</dt>
                <dd>
                  {details.State?.Status ?? "—"}
                  {details.State?.Status === "exited" ? ` (exit ${details.State.ExitCode})` : ""}
                </dd>
                <dt>Created</dt>
                <dd>{formatLocal(details.Created)}</dd>
                <dt>Started</dt>
                <dd>{formatLocal(details.State?.StartedAt)}</dd>
                <dt>Restarts</dt>
                <dd>{details.RestartCount ?? 0}</dd>
                <dt>Ports</dt>
                <dd className="mono">
                  {Object.entries(details.NetworkSettings?.Ports ?? {})
                    .map(([port, bindings]) => (bindings?.length ? `${bindings[0].HostPort}→${port}` : port))
                    .join(", ") || "—"}
                </dd>
              </dl>
            ) : (
              <p className="muted">Loading…</p>
            )}
          </section>

          <section className="card">
            <div className="section-head">
              <h2>Logs</h2>
              {canOperate && (
                <div className="inline-field">
                  last
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={tail}
                    onChange={(e) => setTail(Math.max(1, Math.min(10000, Number(e.target.value) || 1)))}
                  />
                  lines
                  <button className="btn btn-ghost" onClick={() => loadLogs(selected, tail)}>
                    Refresh
                  </button>
                </div>
              )}
            </div>
            {!canOperate && <Notice>Container logs are available to operators and admins.</Notice>}
            <ErrorBanner message={logError} />
            {logs && <pre className="terminal logs">{logs.length ? logs.join("\n") : "(no log output)"}</pre>}
          </section>
        </div>
      )}

      {canOperate && <StartContainerForm onStarted={loadContainers} />}
    </>
  );
}

function StartContainerForm({ onStarted }: { onStarted: () => void }) {
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [cmd, setCmd] = useState("");
  const [containerPort, setContainerPort] = useState("");
  const [hostPort, setHostPort] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const port = containerPort.trim().includes("/") ? containerPort.trim() : `${containerPort.trim()}/tcp`;
      const result = await Api.startContainer({
        container: name.trim(),
        image: image.trim(),
        cmd: cmd.trim() ? cmd.trim().split(/\s+/) : undefined,
        ports: containerPort.trim() && hostPort.trim() ? { [port]: hostPort.trim() } : undefined,
      });
      setMessage(`${result.message}: ${result.id.slice(0, 12)}`);
      onStarted();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Start a container</h2>
      <p className="muted">Pulls the image if needed, then creates and starts the container.</p>
      {message && <Notice>{message}</Notice>}
      <ErrorBanner message={error} />
      <div className="form-grid">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="web-demo" required />
        </Field>
        <Field label="Image">
          <input value={image} onChange={(e) => setImage(e.target.value)} placeholder="nginx:alpine" required />
        </Field>
        <Field label="Command (optional)">
          <input className="mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="sleep 3600" />
        </Field>
        <Field label="Container port (optional)" hint="e.g. 80 or 80/tcp">
          <input value={containerPort} onChange={(e) => setContainerPort(e.target.value)} placeholder="80" />
        </Field>
        <Field label="Host port (optional)">
          <input value={hostPort} onChange={(e) => setHostPort(e.target.value)} placeholder="8080" />
        </Field>
      </div>
      <button className="btn btn-primary" disabled={busy}>
        {busy ? "Starting…" : "Start container"}
      </button>
    </form>
  );
}
