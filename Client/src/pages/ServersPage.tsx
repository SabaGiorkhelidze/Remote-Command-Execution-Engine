import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Api, type ServerInput } from "../api/endpoints";
import { describeError } from "../api/client";
import type { PublicServer } from "../api/types";
import { CloseIcon, LockIcon } from "../components/icons";
import { useConfirm } from "../components/Modal";
import { useToast } from "../components/Toast";
import { ActivePill, ErrorBanner, Field, PageHeader } from "../components/ui";

type Editing = { mode: "create" } | { mode: "edit"; server: PublicServer } | null;

export function ServersPage() {
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
  const [servers, setServers] = useState<PublicServer[] | null>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Api.servers()
      .then(({ servers }) => setServers(servers))
      .catch((err) => setError(describeError(err)));
  }, []);

  useEffect(load, [load]);

  async function setActive(server: PublicServer, active: boolean) {
    if (
      !active &&
      !(await confirm({
        title: `Deactivate ${server.name}?`,
        body: "Commands can no longer be run on it. Its history is kept, and you can reactivate it later.",
        confirmLabel: "Deactivate",
        danger: true,
      }))
    ) {
      return;
    }
    setError(null);
    setBusyId(server.id);
    try {
      if (active) await Api.updateServer(server.id, { isActive: true });
      else await Api.deactivateServer(server.id);
      toast(`${server.name} ${active ? "reactivated" : "deactivated"}.`);
      load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusyId(null);
    }
  }

  const active = servers?.filter((s) => s.isActive).length ?? 0;
  const editingId = editing?.mode === "edit" ? editing.server.id : null;

  return (
    <>
      <PageHeader
        title="Servers"
        subtitle={
          servers
            ? `${servers.length} registered, ${active} active. Deactivated servers keep their history.`
            : "SSH targets. Servers are deactivated, never deleted."
        }
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setEditing({ mode: "create" })}>
            Add server
          </button>
        }
      />
      <ErrorBanner message={error} />

      <div className="servers-layout">
        <div className="server-cards">
          {servers?.map((s) => (
            <article
              key={s.id}
              className={`server-card ${s.isActive ? "" : "off"} ${s.id === editingId ? "selected-card" : ""}`}
              aria-label={s.name}
            >
              <div className="server-card-top">
                <span className="server-name">{s.name}</span>
                <ActivePill active={s.isActive} />
              </div>
              <div className="server-addr">
                {s.sshUser}@{s.host}:{s.port}
              </div>
              {s.isActive ? (
                <div className="server-note quiet">
                  <LockIcon size={14} />
                  Private key stored, never shown
                </div>
              ) : (
                <div className="server-note quiet">Commands can't run here. History is kept.</div>
              )}
              <div className="server-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-pressed={s.id === editingId}
                  onClick={() => setEditing({ mode: "edit", server: s })}
                >
                  {s.id === editingId ? "Editing" : "Edit"}
                </button>
                {s.isActive ? (
                  <button type="button" className="btn btn-sm btn-danger" disabled={busyId === s.id} onClick={() => setActive(s, false)}>
                    Deactivate
                  </button>
                ) : (
                  <button type="button" className="btn btn-sm btn-text" disabled={busyId === s.id} onClick={() => setActive(s, true)}>
                    Reactivate
                  </button>
                )}
              </div>
            </article>
          ))}
          {servers?.length === 0 && (
            <div className="server-card off">
              <span className="server-name">No servers yet</span>
              <span className="server-note quiet">Add the first SSH target to start running commands.</span>
            </div>
          )}
        </div>

        {editing && (
          <aside className="panel panel-pad split-side">
            <ServerForm
              key={editing.mode === "edit" ? editing.server.id : "new"}
              editing={editing}
              onCancel={() => setEditing(null)}
              onSaved={(server) => {
                setEditing(null);
                toast(`${server.name} saved.`);
                load();
              }}
            />
          </aside>
        )}
      </div>
      {confirmDialog}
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
    <form className="side-form" onSubmit={submit} autoComplete="off">
      <div className="side-head">
        <h2>{existing ? `Edit ${existing.name}` : "Add server"}</h2>
        <button type="button" className="btn btn-sm icon-btn btn-text" aria-label="Close" onClick={onCancel}>
          <CloseIcon />
        </button>
      </div>
      <ErrorBanner message={error} />
      <div className="stack">
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="web-01" required autoFocus />
        </Field>
        <div className="row-2">
          <Field label="Host">
            <input className="mono" value={host} onChange={(e) => setHost(e.target.value)} placeholder="10.0.0.5" required />
          </Field>
          <Field label="Port">
            <input
              className="mono"
              type="number"
              min={1}
              max={65535}
              value={port}
              onChange={(e) => setPort(e.target.value)}
              required
            />
          </Field>
        </div>
        <Field label="SSH user">
          <input className="mono" value={sshUser} onChange={(e) => setSshUser(e.target.value)} placeholder="deploy" required />
        </Field>
        <Field
          label={existing ? "Replace private key path" : "Private key path"}
          optional={!!existing}
          hint={
            existing
              ? "Leave empty to keep the current key. The stored path is never sent back to the browser."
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
        <button className="btn btn-light grow" disabled={busy}>
          {busy ? "Saving…" : existing ? "Save changes" : "Add server"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
