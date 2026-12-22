import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Api, type UserPatch } from "../api/endpoints";
import { describeError } from "../api/client";
import type { PublicUser, Role, UserFilters, UserPage } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Modal } from "../components/Modal";
import { Badge, ErrorBanner, Field, Notice, PageHeader, formatLocal } from "../components/ui";
import { MIN_PASSWORD_LENGTH } from "../passwords";

const ROLES: Role[] = ["viewer", "operator", "admin"];
const PAGE_SIZES = [10, 20, 50];

type StatusFilter = "" | "active" | "inactive";

export function UsersPage() {
  const session = useSession();
  const [role, setRole] = useState<"" | Role>("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(20);
  const [data, setData] = useState<UserPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<PublicUser | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    const filters: UserFilters = {
      page,
      limit,
      role: role || undefined,
      isActive: status === "" ? undefined : status === "active",
    };
    setLoading(true);
    return Api.users(filters)
      .then(setData)
      .catch((err) => setError(describeError(err)))
      .finally(() => setLoading(false));
  }, [page, limit, role, status]);

  useEffect(() => {
    load();
  }, [load]);

  async function update(user: PublicUser, patch: UserPatch, done: string) {
    setBusyId(user.id);
    setError(null);
    setMessage(null);
    try {
      await Api.updateUser(user.id, patch);
      setMessage(done);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusyId(null);
      load();
    }
  }

  function changeRole(user: PublicUser, next: Role) {
    if (next === user.role) return;
    void update(user, { role: next }, `"${user.username}" is now ${next}.`);
  }

  function toggleActive(user: PublicUser) {
    const question = user.isActive
      ? `Deactivate "${user.username}"? They are signed out at once and can no longer log in. Their history is kept.`
      : `Reactivate "${user.username}"? They will be able to log in again.`;
    if (!window.confirm(question)) return;
    void update(user, { isActive: !user.isActive }, `"${user.username}" ${user.isActive ? "deactivated" : "reactivated"}.`);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <>
      <PageHeader
        title="Users"
        subtitle="Accounts and roles. Users are deactivated, never deleted, so their history stays attributable."
        actions={
          <button className="btn btn-primary" onClick={() => setCreating(true)} disabled={creating}>
            New user
          </button>
        }
      />
      {message && <Notice>{message}</Notice>}
      <ErrorBanner message={error} />

      {creating && (
        <NewUserForm
          onCancel={() => setCreating(false)}
          onCreated={(user) => {
            setCreating(false);
            setError(null);
            setMessage(`"${user.username}" created as ${user.role}.`);
            load();
          }}
        />
      )}

      <div className="card filters users-filters">
        <Field label="Role">
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as "" | Role);
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as StatusFilter);
              setPage(1);
            }}
          >
            <option value="">All</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </Field>
      </div>

      <div className="card table-card">
        <table className="table">
          <thead>
            <tr>
              <th className="num">ID</th>
              <th>Username</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Created</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data?.users.map((u) => {
              const self = u.id === session.userId;
              const busy = busyId === u.id;
              return (
                <tr key={u.id} className={u.isActive ? "" : "row-inactive"}>
                  <td className="num">{u.id}</td>
                  <td>
                    {u.username} {self && <span className="muted">(you)</span>}
                  </td>
                  <td>{u.email ?? <span className="muted">—</span>}</td>
                  <td>
                    <select
                      className="compact"
                      aria-label={`Role of ${u.username}`}
                      value={u.role}
                      disabled={self || busy}
                      title={self ? "You cannot change your own role" : undefined}
                      onChange={(e) => changeRole(u, e.target.value as Role)}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{u.isActive ? <Badge tone="ok">active</Badge> : <Badge tone="muted">inactive</Badge>}</td>
                  <td className="nowrap">{formatLocal(u.createdAt)}</td>
                  <td className="actions">
                    <button
                      className={u.isActive ? "btn btn-danger" : "btn btn-ghost"}
                      disabled={self || busy}
                      title={self ? "You cannot deactivate your own account" : undefined}
                      onClick={() => toggleActive(u)}
                    >
                      {u.isActive ? "Deactivate" : "Activate"}
                    </button>
                    <button className="btn btn-ghost" disabled={busy} onClick={() => setResetting(u)}>
                      Reset password
                    </button>
                  </td>
                </tr>
              );
            })}
            {data?.users.length === 0 && (
              <tr>
                <td colSpan={7} className="empty">
                  No users match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div className="pager">
          <span className="muted">
            {data ? `${data.total} user${data.total === 1 ? "" : "s"} · page ${data.page} of ${pages}` : loading ? "Loading…" : ""}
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
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-ghost" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <button className="btn btn-ghost" disabled={page >= pages || loading} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </div>
      </div>

      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setMessage(`Password of "${resetting.username}" has been reset.`);
            setResetting(null);
          }}
        />
      )}
    </>
  );
}

function NewUserForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (user: PublicUser) => void }) {
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("viewer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = await Api.createUser({ username: username.trim(), email: email.trim() || null, password, role });
      setPassword("");
      onCreated(user);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={submit} autoComplete="off">
      <h2>New user</h2>
      <ErrorBanner message={error} />
      <div className="form-grid">
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} required />
        </Field>
        <Field label="Email (optional)">
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
          <input
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="Role">
          <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Creating…" : "Create user"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function ResetPasswordModal({ user, onClose, onDone }: { user: PublicUser; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await Api.resetPassword(user.id, password);
      onDone();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`Reset password of "${user.username}"`} onClose={onClose}>
      <form onSubmit={submit} autoComplete="off">
        <ErrorBanner message={error} />
        <p className="muted">Give the new password to the user through a separate channel.</p>
        <div className="stack">
          <Field label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
            <input
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="Repeat new password">
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </Field>
        </div>
        <div className="form-actions modal-actions">
          <button className="btn btn-primary" disabled={busy}>
            {busy ? "Saving…" : "Reset password"}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
