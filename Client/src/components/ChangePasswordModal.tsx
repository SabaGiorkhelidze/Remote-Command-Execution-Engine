import { useState, type FormEvent } from "react";
import { Api } from "../api/endpoints";
import { ApiError, describeError } from "../api/client";
import { MIN_PASSWORD_LENGTH } from "../passwords";
import { Modal } from "./Modal";
import { ErrorBanner, Field } from "./ui";

/** Self-service password change (every role). */
export function ChangePasswordModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentError, setCurrentError] = useState<string | null>(null);
  const mismatch = confirm !== "" && next !== confirm;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (next !== confirm) return;
    setBusy(true);
    setError(null);
    setCurrentError(null);
    try {
      await Api.changePassword(current, next);
      onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.status === 400 && /current password/i.test(err.serverMessage ?? "")) {
        setCurrentError("That is not your current password.");
      } else {
        setError(describeError(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Change password" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <ErrorBanner message={error} />
        <Field label="Current password" error={currentError}>
          <input
            type="password"
            autoComplete="current-password"
            className={currentError ? "invalid" : ""}
            value={current}
            onChange={(e) => {
              setCurrent(e.target.value);
              setCurrentError(null);
            }}
            required
          />
        </Field>
        <Field label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}>
          <input
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={next}
            onChange={(e) => setNext(e.target.value)}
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
            {busy ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
