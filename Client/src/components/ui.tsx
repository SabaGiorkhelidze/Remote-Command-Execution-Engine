import type { ReactNode } from "react";
import type { HistoryItem, Role } from "../api/types";
import { AlertIcon } from "./icons";

export const ROLE_LABEL: Record<Role, string> = {
  viewer: "Viewer",
  operator: "Operator",
  admin: "Administrator",
};

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="alert alert-error" role="alert">
      <AlertIcon />
      <span>{message}</span>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="alert alert-info" role="status">
      <AlertIcon />
      <span>{children}</span>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-title">
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Field({
  label,
  optional,
  hint,
  error,
  children,
}: {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>
        {label} {optional && <span className="field-optional">optional</span>}
      </span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: ReactNode;
  disabled?: boolean;
  title?: string;
}

/** A row of toggle buttons; exactly one is pressed. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  label: string;
  value: T;
  options: SegOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`seg ${className}`}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ActiveStatus({ active }: { active: boolean }) {
  return active ? (
    <span className="status status-ok">
      <span className="dot" />
      active
    </span>
  ) : (
    <span className="status status-off">
      <span className="dot dot-off" />
      inactive
    </span>
  );
}

export function ActivePill({ active }: { active: boolean }) {
  return active ? <span className="pill pill-ok">active</span> : <span className="pill pill-muted">inactive</span>;
}

/** "exit 0" / "exit 2" / "failed" for a logged run (exit code is null when the command never ran). */
export function resultLabel(run: Pick<HistoryItem, "success" | "exitCode">): string {
  if (run.exitCode !== null) return `exit ${run.exitCode}`;
  return run.success ? "ok" : "failed";
}

export function ResultText({ run }: { run: Pick<HistoryItem, "success" | "exitCode"> }) {
  return <span className={`result ${run.success ? "ok" : "fail"}`}>{resultLabel(run)}</span>;
}

function validDate(iso: string | undefined): Date | null {
  if (!iso || iso.startsWith("0001-")) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local date and time of a UTC ISO timestamp from the API: "22 Dec, 09:58:12". */
export function formatLocal(iso: string | undefined): string {
  const date = validDate(iso);
  if (!date) return "—";
  return date.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** Like formatLocal, without seconds. */
export function formatLocalShort(iso: string | undefined): string {
  const date = validDate(iso);
  if (!date) return "—";
  return date.toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
}

/** Time only when the timestamp is today, otherwise date and time. */
export function formatWhen(iso: string, withSeconds = true): string {
  const date = validDate(iso);
  if (!date) return "—";
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: withSeconds ? "2-digit" : undefined,
    hour12: false,
  });
  if (sameDay) return time;
  return `${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

export function formatUtc(iso: string): string {
  const date = validDate(iso);
  return date ? `${date.toISOString().slice(11, 19)} UTC` : "";
}

export const LOCAL_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function initial(name: string): string {
  return (name.trim()[0] ?? "?").toUpperCase();
}
