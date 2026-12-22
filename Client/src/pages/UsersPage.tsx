import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Api, type UserPatch } from "../api/endpoints";
import { ApiError, describeError } from "../api/client";
import type { PublicUser, Role, UserFilters, UserPage } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { CloseIcon } from "../components/icons";
import { Modal, useConfirm } from "../components/Modal";
import { useToast } from "../components/Toast";
import { ActiveStatus, ErrorBanner, Field, formatLocalShort, initial, PageHeader, Segmented } from "../components/ui";
import { MIN_PASSWORD_LENGTH } from "../passwords";

const ROLES: Role[] = ["viewer", "operator", "admin"];
const ROLE_HINT: Record<Role, string> = {
  viewer: "reads history",
  operator: "runs allow-list",
  admin: "everything",
};
const PAGE_SIZES = [10, 20, 50];

type StatusFilter = "" | "active" | "inactive";

export function UsersPage() {
  const session = useSession();
  const toast = useToast();
  const [confirm, confirmDialog] = useConfirm();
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
    void load();
  }, [load]);

  async function update(user: PublicUser, patch: UserPatch, done: string) {
    setBusyId(user.id);
    setError(null);
    try {
      await Api.updateUser(user.id, patch);
      toast(done);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusyId(null);
      void load();
    }
  }

  async function changeRole(user: PublicUser, next: Role) {
    if (next === user.role) return;
    if (
      next === "admin" &&
      !(await confirm({
        title: `Make ${user.username} an admin?`,
        body: "Admins can run any command, manage servers and manage users.",
        confirmLabel: "Make admin",
      }))
    ) {
      return; // the select is controlled, so it shows the old role again
    }
    void update(user, { role: next }, `${user.username} is now ${next}.`);
  }

  async function toggleActive(user: PublicUser) {
    const ok = await confirm(
      user.isActive
        ? {
            title: `Deactivate ${user.username}?`,
            body: "They are signed out at once and can no longer log in. Their history is kept, and you can reactivate them later.",
            confirmLabel: "Deactivate",
            danger: true,
          }
        : {
            title: `Reactivate ${user.username}?`,
            body: "They will be able to log in again with their current password.",
            confirmLabel: "Reactivate",
          }
    );
    if (ok) void update(user, { isActive: !user.isActive }, `${user.username} ${user.isActive ? "deactivated" : "reactivated"}.`);
  }

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
  const filtered = role !== "" || status !== "";

  return (
    <>
      <PageHeader
        title="Users"
        subtitle={
          data && !filtered
            ? `${data.total} account${data.total === 1 ? "" : "s"}. Users are deactivated, never deleted.`
            : "Users are deactivated, never deleted."
        }
        actions={
          <button type="button" className="btn btn-light" onClick={() => setCreating(true)}>
            New user
          </button>
        }
      />

      <div className="toolbar">
        <Segmented<"" | Role>
          label="Role"
          value={role}
          onChange={(v) => {
            setRole(v);
            setPage(1);
          }}
          options={[{ value: "", label: "All roles" }, ...ROLES.map((r) => ({ value: r, label: r }))]}
        />
        <Segmented<StatusFilter>
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={[
            { value: "", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "inactive", label: "Inactive" },
          ]}
        />
      </div>

      <ErrorBanner message={error} />

      <div className="split">
        <section className="panel split-main" aria-label="Users" aria-busy={loading}>
          <div className="table-scroll">
            <table className="t">
              <thead>
                <tr>
                  <th scope="col" style={{ width: "32%" }}>
                    User
                  </th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col" className="num">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {data?.users.map((u) => {
                  const self = u.id === session.userId;
                  const busy = busyId === u.id;
                  return (
                    <tr key={u.id} className={u.isActive ? "" : "inactive"}>
                      <td>
                        <div className="user-cell">
                          <span className="initial" aria-hidden="true">
                            {initial(u.username)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="user-name">
                              {u.username} {self && <span className="pill pill-accent">you</span>}
                            </div>
                            <div className="sub">{u.email ?? "no email"}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <select
                          className="compact"
                          aria-label={`Role of ${u.username}`}
                          value={u.role}
                          disabled={self || busy}
                          title={self ? "You cannot change your own role" : undefined}
                          onChange={(e) => void changeRole(u, e.target.value as Role)}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <ActiveStatus active={u.isActive} />
                      </td>
                      <td className="nowrap" style={{ fontSize: 13, color: "var(--text-2)" }}>
                        {formatLocalShort(u.createdAt)}
                      </td>
                      <td className="actions">
                        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => setResetting(u)}>
                          Reset password
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm ${u.isActive ? "btn-danger" : "btn-text"}`}
                          disabled={self || busy}
                          title={self ? "You cannot deactivate your own account" : undefined}
                          onClick={() => void toggleActive(u)}
                        >
                          {u.isActive ? "Deactivate" : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {data?.users.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty">
                      No users match these filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>
              {data
                ? `${data.total} user${data.total === 1 ? "" : "s"} · page ${data.page} of ${pages}`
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

        {creating && (
          <aside className="panel panel-pad split-side">
            <NewUserForm
              onCancel={() => setCreating(false)}
              onCreated={(user) => {
                setCreating(false);
                setError(null);
                toast(`${user.username} created as ${user.role}.`);
                void load();
              }}
            />
          </aside>
        )}
      </div>

      {resetting && (
        <ResetPasswordModal
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            toast(`Password of ${resetting.username} has been reset.`);
            setResetting(null);
          }}
        />
      )}
      {confirmDialog}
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
  const [usernameError, setUsernameError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setUsernameError(null);
    try {
      const { user } = await Api.createUser({ username: username.trim(), email: email.trim() || null, password, role });
      setPassword("");
      onCreated(user);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setUsernameError(err.serverMessage ?? "This username is taken.");
      else setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="side-form" onSubmit={submit} autoComplete="off">
      <div className="side-head">
        <h2>New user</h2>
        <button type="button" className="btn btn-sm icon-btn btn-text" aria-label="Close" onClick={onCancel}>
          <CloseIcon />
        </button>
      </div>
      <ErrorBanner message={error} />
      <div className="stack">
        <Field label="Username" error={usernameError}>
          <input
            className={usernameError ? "invalid" : ""}
            value={username}
            onChange={(e) => {
              setUsername(e.target.value);
              setUsernameError(null);
            }}
            required
            autoFocus
          />
        </Field>
        <Field label="Email" optional>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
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
        <fieldset className="roles">
          <legend>Role</legend>
          <div className="role-cards">
            {ROLES.map((r) => (
              <label key={r} className="role-card">
                <span>
                  <input type="radio" name="new-user-role" value={r} checked={role === r} onChange={() => setRole(r)} />
                  {r}
                </span>
                <small>{ROLE_HINT[r]}</small>
              </label>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="form-actions">
        <button className="btn btn-primary grow" disabled={busy}>
          {busy ? "Creating…" : "Create user"}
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
  const mismatch = confirm !== "" && password !== confirm;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) return;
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
    <Modal title={`Reset password of ${user.username}`} onClose={onClose}>
      <form className="stack" onSubmit={submit} autoComplete="off">
        <p>Give the new password to the user through a separate channel.</p>
        <ErrorBanner message={error} />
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
        <Field label="Repeat new password" error={mismatch ? "The passwords do not match." : null}>
          <input
            type="password"
            autoComplete="new-password"
            className={mismatch ? "invalid" : ""}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </Field>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy || mismatch}>
            {busy ? "Saving…" : "Reset password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
