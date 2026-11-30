import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Spinner } from "./ui";

// admin: only admins; agent: only partner agents; candidate: staff and agents are sent to their own area instead.
export function RequireAuth({ admin, agent, candidate, children }: { admin?: boolean; agent?: boolean; candidate?: boolean; children: ReactNode }) {
  const { session, isAdmin, isPresenter, isAgent, loading } = useAuth();
  const location = useLocation();
  const isAdminPreview = candidate && isAdmin && new URLSearchParams(location.search).has("preview");
  const home = isAdmin ? "/admin" : isPresenter ? "/onlinesessions?present=1" : isAgent ? "/agent" : "/dashboard";

  if (loading) return <Spinner />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (admin && !isAdmin) return <Navigate to={home} replace />;
  // Admins may open an agent's dashboard read-only with /agent?as=email.
  const isAgentPreview = agent && isAdmin && new URLSearchParams(location.search).has("as");
  if (agent && !isAgent && !isAgentPreview) return <Navigate to={home} replace />;
  if (candidate && isAdmin && !isAdminPreview) return <Navigate to="/admin" replace />;
  if (candidate && isPresenter && !isAdminPreview) return <Navigate to="/onlinesessions?present=1" replace />;
  if (candidate && isAgent && !isAdminPreview) return <Navigate to="/agent" replace />;
  return <>{children}</>;
}
