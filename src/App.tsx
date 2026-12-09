import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./lib/auth";
import { I18nProvider } from "./lib/i18n";
import { supabaseConfigured } from "./lib/supabase";
import { Layout } from "./components/Layout";
import { RequireAuth } from "./components/RequireAuth";
import { SeoController } from "./components/SeoController";
import { Alert, Spinner } from "./components/ui";
import { Apply } from "./pages/Apply";
import { Login } from "./pages/Login";
import { ResetPassword } from "./pages/ResetPassword";
import { ResourcesPage } from "./pages/Resources";
import { CallPage, CandidateLayout, DocumentsPage, InvitePage, ProgrammePage, SettingsPage } from "./pages/Dashboard";

// Heavy, staff-only screens (PDF, animation, admin tables) load on demand.
const EmailPreferences = lazy(() => import("./pages/EmailPreferences").then((m) => ({ default: m.EmailPreferences })));
const ConfirmCall = lazy(() => import("./pages/ConfirmCall").then((m) => ({ default: m.ConfirmCall })));
const OnlineSessions = lazy(() => import("./pages/sessions/OnlineSessions").then((m) => ({ default: m.OnlineSessions })));
const PresenterLogin = lazy(() => import("./pages/PresenterLogin").then((m) => ({ default: m.PresenterLogin })));
const HeroLanding = lazy(() => import("./pages/hero/HeroLanding").then((m) => ({ default: m.HeroLanding })));
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout").then((m) => ({ default: m.AdminLayout })));
const Support = lazy(() => import("./pages/admin/Support").then((m) => ({ default: m.Support })));
const Requests = lazy(() => import("./pages/admin/Requests").then((m) => ({ default: m.Requests })));
const CalendarPage = lazy(() => import("./pages/admin/CalendarPage").then((m) => ({ default: m.CalendarPage })));
const SessionsDashboard = lazy(() => import("./pages/admin/SessionsDashboard").then((m) => ({ default: m.SessionsDashboard })));
const AdminAccount = lazy(() => import("./pages/admin/AdminLayout").then((m) => ({ default: m.AdminAccount })));
const Team = lazy(() => import("./pages/admin/Team").then((m) => ({ default: m.Team })));
const EmailMarketing = lazy(() => import("./pages/admin/EmailMarketing").then((m) => ({ default: m.EmailMarketing })));
const Agents = lazy(() => import("./pages/admin/Agents").then((m) => ({ default: m.Agents })));
const agentPage = (name: "AgentLayout" | "AgentStudents" | "AgentAddStudent" | "AgentStudentPage" | "AgentAccount") =>
  lazy(() => import("./pages/agent/AgentPortal").then((m) => ({ default: m[name] })));
const AgentLayout = agentPage("AgentLayout");
const AgentStudents = agentPage("AgentStudents");
const AgentAddStudent = agentPage("AgentAddStudent");
const AgentStudentPage = agentPage("AgentStudentPage");
const AgentAccount = agentPage("AgentAccount");
const SchoolVisaProcess = lazy(() => import("./pages/admin/SchoolVisaProcess").then((m) => ({ default: m.SchoolVisaProcess })));

export function App() {
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-6">
        <Alert>
          Supabase is not configured. Copy <code>.env.example</code> to <code>.env</code> and fill in{" "}
          <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>.
        </Alert>
      </div>
    );
  }

  return (
    <I18nProvider>
    <AuthProvider>
      <BrowserRouter>
        <SeoController />
        <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="onlinesessions" element={<OnlineSessions />} />
          {/* Cinematic Study in Malta landing (in development): full-bleed, outside Layout. */}
          <Route path="study-in-malta" element={<HeroLanding />} />
          {/* Old address: Vercel redirects it too (vercel.json); this covers in-app links. */}
          <Route path="hero" element={<Navigate to="/study-in-malta" replace />} />
          <Route element={<Layout />}>
            <Route index element={<Apply />} />
            <Route path="login" element={<Login />} />
            {/* Nikolai's personal one-click link (/loginnikki#k=…): no email, no code; stays signed in. */}
            <Route path="loginnikki" element={<PresenterLogin email="ncalleja@outreachrecruitment.net" name="Nikolai" />} />
            {/* One-click link from the "session confirmed" team email (/go#k=…&c=<candidate>): opens that session. */}
            <Route path="go" element={<PresenterLogin />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path="confirm-call" element={<ConfirmCall />} />
            <Route path="email-preferences" element={<EmailPreferences />} />
            <Route
              path="dashboard"
              element={
                <RequireAuth candidate>
                  <CandidateLayout />
                </RequireAuth>
              }
            >
              <Route index element={<CallPage />} />
              <Route path="programme" element={<ProgrammePage />} />
              <Route path="documents" element={<DocumentsPage />} />
              <Route path="resources" element={<ResourcesPage />} />
              <Route path="invite" element={<InvitePage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>
            {/* Partner agents: their own students and documents only. */}
            <Route
              path="agent"
              element={
                <RequireAuth agent>
                  <AgentLayout />
                </RequireAuth>
              }
            >
              <Route index element={<AgentStudents />} />
              <Route path="add" element={<AgentAddStudent />} />
              <Route path="students/:id" element={<AgentStudentPage />} />
              <Route path="account" element={<AgentAccount />} />
            </Route>
            <Route
              path="admin"
              element={
                <RequireAuth admin>
                  <AdminLayout />
                </RequireAuth>
              }
            >
              <Route index element={<Requests />} />
              <Route path="new-leads" element={<Requests key="new" mode="new" />} />
              <Route path="documents" element={<Requests key="documents" mode="documents" />} />
              <Route path="not-interested" element={<Requests key="not_interested" mode="not_interested" />} />
              <Route path="awaiting-confirmation" element={<Requests key="awaiting" mode="awaiting" />} />
              <Route path="waiting-for-candidate" element={<Navigate to="/admin" replace />} />
              <Route path="cancelled-appointments" element={<Requests key="cancelled" mode="cancelled" />} />
              <Route path="upcoming" element={<Requests key="upcoming" mode="upcoming" />} />
              <Route path="overdue" element={<Requests key="overdue" mode="overdue" />} />
              <Route path="interviewed" element={<Requests key="interviewed" mode="interviewed" />} />
              <Route path="school-visa-process" element={<SchoolVisaProcess />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="sessions" element={<SessionsDashboard />} />
              <Route path="support" element={<Support />} />
              <Route path="team" element={<Team />} />
              <Route path="agents" element={<Agents />} />
              <Route path="email-marketing" element={<EmailMarketing />} />
              <Route path="settings" element={<AdminAccount />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
    </I18nProvider>
  );
}
