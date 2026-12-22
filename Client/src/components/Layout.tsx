import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useAuth, useSession } from "../auth/AuthContext";
import { navFor } from "../nav";
import { ChangePasswordModal } from "./ChangePasswordModal";
import { Notice, RoleBadge } from "./ui";

export function Layout() {
  const session = useSession();
  const [changingPassword, setChangingPassword] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(timer);
  }, [message]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">&gt;_</span> Remote Command Engine
        </div>
        <nav className="nav">
          {navFor(session.role).map((item) => (
            <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <UserMenu onChangePassword={() => setChangingPassword(true)} />
      </header>
      <main className="content">
        {message && <Notice>{message}</Notice>}
        <Outlet />
      </main>
      {changingPassword && (
        <ChangePasswordModal
          onClose={() => setChangingPassword(false)}
          onChanged={() => {
            setChangingPassword(false);
            setMessage("Your password has been changed.");
          }}
        />
      )}
    </div>
  );
}

function UserMenu({ onChangePassword }: { onChangePassword: () => void }) {
  const session = useSession();
  const { logout } = useAuth();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="user" ref={root}>
      <button className="user-trigger" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="user-name">{session.username}</span>
        <RoleBadge role={session.role} />
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <div className="menu" role="menu">
          <button
            role="menuitem"
            className="menu-item"
            onClick={() => {
              setOpen(false);
              onChangePassword();
            }}
          >
            Change password
          </button>
          <button role="menuitem" className="menu-item" onClick={() => logout()}>
            Log out
          </button>
        </div>
      )}
    </div>
  );
}
