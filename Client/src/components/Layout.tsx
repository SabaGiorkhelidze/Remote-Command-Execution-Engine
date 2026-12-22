import { NavLink, Outlet } from "react-router-dom";
import { useAuth, useSession } from "../auth/AuthContext";
import { navFor } from "../nav";
import { RoleBadge } from "./ui";

export function Layout() {
  const session = useSession();
  const { logout } = useAuth();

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
        <div className="user">
          <span className="user-name">{session.username}</span>
          <RoleBadge role={session.role} />
          <button className="btn btn-ghost" onClick={() => logout()}>
            Log out
          </button>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
