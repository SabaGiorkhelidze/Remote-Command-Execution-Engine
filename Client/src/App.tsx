import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import type { Role } from "./api/types";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { Layout } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { homeFor } from "./nav";
import { DockerPage } from "./pages/DockerPage";
import { HistoryPage } from "./pages/HistoryPage";
import { LoginPage } from "./pages/LoginPage";
import { RunCommandPage } from "./pages/RunCommandPage";
import { ServersPage } from "./pages/ServersPage";
import { UsersPage } from "./pages/UsersPage";

/** Client-side convenience only; the API returns 403 regardless. */
function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  if (!roles.includes(session.role)) return <Navigate to={homeFor(session.role)} replace />;
  return <>{children}</>;
}

function AppRoutes() {
  const { session } = useAuth();
  const home = session ? homeFor(session.role) : "/login";

  return (
    <Routes>
      <Route path="/login" element={session ? <Navigate to={home} replace /> : <LoginPage />} />
      <Route element={session ? <Layout /> : <Navigate to="/login" replace />}>
        <Route index element={<Navigate to={home} replace />} />
        <Route path="run" element={<RequireRole roles={["operator", "admin"]}><RunCommandPage /></RequireRole>} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="docker" element={<DockerPage />} />
        <Route path="servers" element={<RequireRole roles={["admin"]}><ServersPage /></RequireRole>} />
        <Route path="users" element={<RequireRole roles={["admin"]}><UsersPage /></RequireRole>} />
      </Route>
      <Route path="*" element={<Navigate to={home} replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
