import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Api, type ServerInput } from "../api/endpoints";
import { describeError } from "../api/client";
import type { PublicServer } from "../api/types";
import { Badge, ErrorBanner, Field, Notice, PageHeader } from "../components/ui";

type Editing = { mode: "create" } | { mode: "edit"; server: PublicServer } | null;

export function ServersPage() {
  const [servers, setServers] = useState<PublicServer[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    Api.servers()
      .then(({ servers }) => setServers(servers))
      .catch((err) => setError(describeError(err)));
  }, []);

  useEffect(load, [load]);

  async function setActive(server: PublicServer, active: boolean) {
    if (!active && !window.confirm(`Deactivate "${server.name}"? Commands can no longer be run on it; its history is kept.`)) {
      return;
    }
    setError(null);
    try {
      if (active) await Api.updateServer(server.id, { isActive: true });
      else await Api.deactivateServer(server.id);
      setMessage(`"${server.name}" ${active ? "reactivated" : "deactivated"}.`);
      load();
    } catch (err) {
      setError(describeError(err));
    }
  }

  return (
    <>
      <PageHeader
        title="Servers"
        subtitle="SSH targets. Deactivating keeps the history; servers are never deleted."
        actions={
          <button className="btn btn-primary" onClick={() => setEditing({ mode: "create" })}>
            Add server
          </button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <ErrorBanner message={error} />

      {editing && (
        <ServerForm
          key={editing.mode === "edit" ? editing.server.id : "new"}
          editing={editing}
          onCancel={() => setEditing(null)}
          onSaved={(server) => {
            setEditing(null);
            setMessage(`"${server.name}" saved.`);
            load();
          }}
        />
      )}

      <div className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th className="num">ID</th>
              <th>Name</th>
              <th>Host</th>
              <th className="num">Port</th>
              <th>SSH user</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {servers?.map((s) => (
              <tr key={s.id} className={s.isActive ? "" : "row-inactive"}>
                <td className="num">{s.id}</td>
                <td>{s.name}</td>
                <td className="mono">{s.host}</td>
                <td className="num">{s.port}</td>
                <td className="mono">{s.sshUser}</td>
                <td>{s.isActive ? <Badge tone="ok">active</Badge> : <Badge tone="muted">inactive</Badge>}</td>
                <td className="actions">
                  <button className="btn btn-ghost" onClick={() => setEditing({ mode: "edit", server: s })}>
                    Edit
                  </button>
                  {s.isActive ? (
                    <button className="btn btn-danger" onClick={() => setActive(s, false)}>
                      Deactivate
                    </button>
                  ) : (
                    <button className="btn btn-ghost" onClick={() => setActive(s, true)}>
                      Reactivate
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {servers?.length === 0 && (
              <tr>
                <td colSpan={7} className="empty">
                  No servers yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function ServerForm({
  editing,
  onCancel,
  onSaved,
}: {
  editing: Exclude<Editing, null>;
  onCancel: () => void;
  onSaved: (server: PublicServer) => void;
}) {
  const existing = editing.mode === "edit" ? editing.server : null;
  const [name, setName] = useState(existing?.name ?? "");
  const [host, setHost] = useState(existing?.host ?? "");
  const [port, setPort] = useState(String(existing?.port ?? 22));
  const [sshUser, setSshUser] = useState(existing?.sshUser ?? "");
  // keyRef is write-only: never pre-filled, and only sent when a new value is typed.
  const [keyRef, setKeyRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const input: ServerInput = { name: name.trim(), host: host.trim(), port: Number(port), sshUser: sshUser.trim() };
    if (keyRef.trim()) input.keyRef = keyRef.trim();
    try {
      const { server } = existing ? await Api.updateServer(existing.id, input) : await Api.createServer(input);
      setKeyRef("");
      onSaved(server);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} autoComplete="off">
      <h2>{existing ? `Edit "${existing.name}"` : "Add server"}</h2>
      <ErrorBanner message={error} />
      <div className="form-grid">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Host">
          <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="10.0.0.5" required />
        </Field>
        <Field label="Port">
          <input type="number" min={1} max={65535} value={port} onChange={(e) => setPort(e.target.value)} required />
        </Field>
        <Field label="SSH user">
          <input value={sshUser} onChange={(e) => setSshUser(e.target.value)} required />
        </Field>
        <Field
          label={existing ? "Replace private key path (optional)" : "Private key path"}
          hint={
            existing
              ? "Leave empty to keep the current key. The stored path is never shown."
              : "Path to the key file on the API host. It is stored but never shown again."
          }
        >
          <input
            className="mono"
            value={keyRef}
            onChange={(e) => setKeyRef(e.target.value)}
            placeholder={existing ? "unchanged" : "/etc/rcee/keys/id_ed25519"}
            required={!existing}
          />
        </Field>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
