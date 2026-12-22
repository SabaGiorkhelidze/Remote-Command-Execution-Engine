import { useEffect, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth, useSession } from "../auth/AuthContext";
import { navFor } from "../nav";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { BoxIcon, ClockIcon, LockIcon, LogoutIcon, ServerIcon, TerminalIcon, UserIcon } from "./icons";
import { useToast } from "./Toast";
import { initial, ROLE_LABEL } from "./ui";

const ICONS: Record<string, ReactNode> = {
  "/run": <TerminalIcon />,
  "/history": <ClockIcon />,
  "/docker": <BoxIcon />,
  "/servers": <ServerIcon />,
  "/users": <UserIcon />,
};

export function Layout() {
  const session = useSession();
  const toast = useToast();
  const [changingPassword, setChangingPassword] = useState(false);

  return (
    <div className="shell">
      <nav className="rail" aria-label="Main">
        <div className="brand-mark" title="Remote Command Engine">
          &gt;_
        </div>
        {navFor(session.role).map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            aria-label={item.label}
            className={({ isActive }) => (isActive ? "rail-link active" : "rail-link")}
          >
            {ICONS[item.to]}
            <span className="tip" aria-hidden="true">
              {item.label}
            </span>
          </NavLink>
        ))}
        <AccountMenu onChangePassword={() => setChangingPassword(true)} />
      </nav>
      <main className="content">
        <Outlet />
      </main>
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onChanged={() => {
            setChangingPassword(false);
            toast("Your password has been changed.");
          }}
        />
      )}
    </div>
  );
}

function AccountMenu({ onChangePassword }: { onChangePassword: () => void }) {
  const session = useSession();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        root.current?.querySelector<HTMLElement>(".avatar-btn")?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="account" ref={root}>
      <button
        type="button"
        className="avatar-btn"
        aria-label={`Account: ${session.username}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {initial(session.username)}
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Account">
          <div className="menu-head">
            <strong>{session.username}</strong>
            <span>{ROLE_LABEL[session.role]}</span>
          </div>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              onChangePassword();
            }}
          >
            <LockIcon />
            Change password
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={() => logout()}>
            <LogoutIcon />
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
