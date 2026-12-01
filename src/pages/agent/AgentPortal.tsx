import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, Outlet, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  CalendarCheck,
  CheckCircle2,
  Circle,
  FileCheck2,
  GraduationCap,
  Mail,
  MessageCircle,
  Search,
  Settings,
  UserPlus,
  UsersRound,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { documentTypesFor, formatSlot, waLink } from "../../lib/options";
import { COUNTRIES } from "../../lib/countries";
import type { Consultation, DocumentRow } from "../../lib/types";
import { Alert, Button, Card, Spinner } from "../../components/ui";
import { CountryPicker } from "../../components/CountryPicker";
import type { TabItem } from "../../components/TabBar";
import { AppShell, Fab, StatStrip } from "../../components/dash";
import { AccountSettings } from "../Settings";
import { DocumentSlot, requiredProgress } from "../Dashboard";
import { ONLINE_ENGLISH_COURSE } from "../sessions/data";
import { SlotGrid } from "../../components/SlotGrid";
import { useFreeTimes } from "../../lib/freeTimes";

// ---------------------------------------------------------------- booking the free call

const CALL_ERRORS: Record<string, string> = {
  TAKEN: "Sorry, that time was just taken. Please choose another one.",
  TOO_LATE: "The call is less than 12 hours away, so it can't be changed here. Please contact Outreach.",
  INVALID_TIME: "Please choose one of the times shown.",
  NOT_ALLOWED: "You can only book calls for your own students.",
};

export async function bookCall(consultationId: string, at: string) {
  const { error } = await supabase.rpc("agent_request_call", { p_consultation_id: consultationId, p_at: at });
  if (!error) return null;
  const code = Object.keys(CALL_ERRORS).find((k) => error.message.includes(k));
  return code ? CALL_ERRORS[code] : error.message.includes("agent_request_call") ? "Booking isn't switched on yet — please contact Outreach." : error.message;
}

const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const at = (iso: string, timeZone?: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone }).format(new Date(iso));

/** Free call times (same as candidates see), shown in the agent's own time zone, with the Malta time of the pick. */
function CallTimePicker({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const { times, loading } = useFreeTimes(2);
  if (loading) return <p className="text-sm text-slate-500">Loading free times…</p>;
  if (!times.length) return <p className="text-sm text-slate-500">No free times in the next weeks — Outreach will contact the student to agree a time.</p>;
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">Times in your time zone ({myZone()}) · 20-minute call on Google Meet</p>
      <SlotGrid times={times} value={value} onChange={onChange} />
      {value && (
        <p className="rounded-lg bg-brand/5 px-3 py-2 text-sm text-navy">
          <CalendarCheck className="me-1.5 inline h-4 w-4 text-brand" />
          <strong>{at(value)}</strong>
          {myZone() !== "Europe/Malta" && <span className="text-slate-500"> · Malta: {at(value, "Europe/Malta")}</span>}
        </p>
      )}
    </div>
  );
}

/** Call card on the student page: book, see the status, or change the time. */
function StudentCall({ s, preview, onBooked }: { s: AgentStudent; preview: boolean; onBooked: () => void }) {
  const booked = (s.call_status === "requested" || s.call_status === "confirmed") && !!s.preferred_call_at && !s.call_declined_at;
  const [editing, setEditing] = useState(!booked);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => setEditing(!booked), [booked]);

  if (s.status === "interviewed") return null;
  const changeable = !booked || s.call_status !== "confirmed" || new Date(s.preferred_call_at!).getTime() > Date.now() + 12 * 3_600_000;

  const save = async () => {
    if (!value) return setError("Please choose a time.");
    setError("");
    setSaving(true);
    const e = await bookCall(s.id, value);
    setSaving(false);
    if (e) return setError(e);
    setValue("");
    onBooked();
  };

  return (
    <Card>
      <div className="space-y-4 px-5 py-6 sm:px-7">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-black">
            <CalendarCheck className="h-5 w-5 text-brand" /> Free call with Outreach
          </h2>
          <p className="text-sm text-slate-500">Choose the date and time for the student's 20-minute consultation, like they would when booking themselves.</p>
        </div>
        {booked && !editing ? (
          <div className="space-y-3">
            <div className={`rounded-xl px-4 py-3 ring-1 ${s.call_status === "confirmed" ? "bg-emerald-50 ring-emerald-200" : "bg-amber-50 ring-amber-200"}`}>
              <p className="font-black text-navy">{at(s.preferred_call_at!)}</p>
              {myZone() !== "Europe/Malta" && <p className="text-xs text-slate-500">Malta: {at(s.preferred_call_at!, "Europe/Malta")}</p>}
              <p className={`mt-1 text-sm font-bold ${s.call_status === "confirmed" ? "text-emerald-700" : "text-amber-800"}`}>
                {s.call_status === "confirmed"
                  ? "✓ Confirmed — the student received the Google Meet link by email."
                  : "Awaiting confirmation — Outreach confirms it and emails the student the Google Meet link."}
              </p>
            </div>
            {changeable && !preview && (
              <button onClick={() => setEditing(true)} className="text-sm font-bold text-brand hover:underline">
                Change the time
              </button>
            )}
          </div>
        ) : (
          <div className={`space-y-3 ${preview ? "pointer-events-none opacity-70" : ""}`}>
            <CallTimePicker value={value} onChange={setValue} />
            {error && <Alert>{error}</Alert>}
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={save} loading={saving} disabled={!value || preview}>
                <CalendarCheck className="h-4 w-4" /> {booked ? "Change to this time" : "Book this time"}
              </Button>
              {booked && (
                <button onClick={() => setEditing(false)} className="text-sm font-bold text-slate-500 hover:text-navy">
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

export interface Agent {
  email: string;
  full_name: string;
  company: string | null;
  phone: string | null;
  country: string | null;
  active: boolean;
  created_at: string;
}

type StudentDoc = Pick<DocumentRow, "id" | "doc_type" | "review_status">;
export type AgentStudent = Consultation & { agent_email: string | null; documents: StudentDoc[] };

interface AgentContext {
  agent: Agent | null;
  students: AgentStudent[] | null;
  reload: () => Promise<void>;
  userId: string;
  /** Admin viewing an agent's dashboard (/agent?as=email): read-only. */
  preview: boolean;
  /** Link helper that keeps ?as= while previewing. */
  to: (path: string) => string;
}
const useAgent = () => useOutletContext<AgentContext>();

// ---------------------------------------------------------------- shared helpers (also used by Admin → Agents)

export const PROGRAMME_TYPES = [
  { value: "english_malta", label: "English course in Malta", path: "english", course: "English Language Course in Malta" },
  { value: "english_online", label: "Study English Online", path: "english", course: ONLINE_ENGLISH_COURSE },
  { value: "diploma", label: "Diploma", path: "higher_education" },
  { value: "bachelor", label: "Bachelor's degree", path: "higher_education" },
  { value: "master", label: "Master's degree", path: "higher_education" },
] as const;

export const FIELDS = [
  { value: "Business Administration", label: "Business and Management" },
  { value: "Tourism & Hospitality", label: "Tourism and Hospitality" },
  { value: "Accountancy & Finance", label: "Accounting and Finance" },
  { value: "Information Technology", label: "Information Technology" },
  { value: "Health & Social Care", label: "Health and Social Care" },
  { value: "Logistics", label: "Logistics and Supply Chain" },
];

const LEVEL_LABEL: Record<string, string> = { diploma: "Diploma", bachelor: "Bachelor's", master: "Master's" };

export const programmeOf = (c: Pick<Consultation, "desired_course" | "tracking">) => {
  const level = LEVEL_LABEL[c.tracking?.level ?? ""];
  const course = FIELDS.find((f) => f.value === c.desired_course)?.label ?? c.desired_course ?? "—";
  return level ? `${level} · ${course}` : course;
};

/** Where the student is, in words an agent understands, plus a colour. */
export function studentStage(c: Pick<Consultation, "status" | "call_status" | "preferred_call_at">): { label: string; tone: string } {
  if (c.status === "not_interested") return { label: "Not continuing", tone: "bg-slate-100 text-slate-500" };
  if (c.status === "no_show") return { label: "Missed the call", tone: "bg-red-50 text-brand-red" };
  if (c.status === "interviewed") return { label: "Interviewed", tone: "bg-emerald-50 text-emerald-700" };
  if (c.call_status === "confirmed" && c.preferred_call_at)
    return { label: `Call ${formatSlot(c.preferred_call_at, { weekday: "short", month: "short" })}`, tone: "bg-brand/10 text-brand" };
  return { label: "Added · we'll contact them", tone: "bg-amber-50 text-amber-800" };
}

export const docProgress = (s: AgentStudent) => requiredProgress(s, s.documents as DocumentRow[]);

function ProgressBar({ done, total }: { done: number; total: number }) {
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
        <span className={`block h-full rounded-full ${done >= total ? "bg-emerald-500" : "bg-brand"}`} style={{ width: `${total ? (done / total) * 100 : 100}%` }} />
      </span>
      <span className="text-xs font-bold text-slate-500">
        {done}/{total}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------- layout

export function AgentLayout() {
  const { session, signOut, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const as = isAdmin ? params.get("as")?.trim().toLowerCase() || null : null;
  const email = as ?? (session?.user.email ?? "").toLowerCase();
  const preview = !!as;
  const to = useCallback((path: string) => (as ? `${path}${path.includes("?") ? "&" : "?"}as=${encodeURIComponent(as)}` : path), [as]);
  const [agent, setAgent] = useState<Agent | null>(null);
  const [students, setStudents] = useState<AgentStudent[] | null>(null);

  const reload = useCallback(async () => {
    const [a, s] = await Promise.all([
      supabase.from("agents").select("*").eq("email", email).maybeSingle(),
      supabase
        .from("consultations")
        .select("*, documents(id, doc_type, review_status)")
        .eq("agent_email", email)
        .order("created_at", { ascending: false }),
    ]);
    setAgent(a.data as Agent | null);
    setStudents((s.data ?? []) as AgentStudent[]);
  }, [email]);

  useEffect(() => {
    reload();
  }, [reload]);

  const name = agent?.full_name || email.split("@")[0];
  const items: TabItem[] = [
    { to: to("/agent"), label: "My students", icon: UsersRound, end: true, badge: students?.length ? <span className="rounded-full bg-brand/10 px-2 py-0.5 text-xs font-bold text-brand">{students.length}</span> : undefined },
    { to: to("/agent/add"), label: "Add a student", icon: UserPlus },
    { to: to("/agent/account"), label: "My account", icon: Settings },
  ];

  return (
    <AppShell
      name={name}
      welcome={`Welcome, ${name.split(" ")[0]}!`}
      role={agent?.company ? `Agent · ${agent.company}` : "Partner agent"}
      items={items}
      label="Agent"
      signOutLabel="Log out"
      onSignOut={async () => {
        await signOut();
        navigate("/");
      }}
      fab={<Fab to={to("/agent/add")} label="Add a student" icon={UserPlus} />}
    >
      {preview && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
          <span>
            <strong>Preview:</strong> you are seeing {agent?.full_name ?? as}'s agent dashboard exactly as they see it. Read only — adding students and uploads are switched off.
          </span>
          <Link to="/admin/agents" className="font-bold underline">
            Back to Agents
          </Link>
        </div>
      )}
      {preview && agent === null && students !== null && <Alert>No agent with the email {as}.</Alert>}
      <Outlet context={{ agent, students, reload, userId: session!.user.id, preview, to } satisfies AgentContext} />
    </AppShell>
  );
}

// ---------------------------------------------------------------- my students

const FILTERS = [
  { key: "all", label: "All" },
  { key: "docs", label: "Missing documents" },
  { key: "booked", label: "Call booked" },
  { key: "interviewed", label: "Interviewed" },
  { key: "closed", label: "Closed" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];

const isClosed = (s: AgentStudent) => s.status === "not_interested" || s.status === "no_show";
const matches = (s: AgentStudent, f: FilterKey) => {
  if (f === "docs") return !isClosed(s) && docProgress(s).done < docProgress(s).total;
  if (f === "booked") return s.call_status === "confirmed" && s.status !== "interviewed" && !isClosed(s);
  if (f === "interviewed") return s.status === "interviewed";
  if (f === "closed") return isClosed(s);
  return true;
};

export function AgentStudents() {
  const { students, agent, to } = useAgent();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (students ?? []).filter((x) => matches(x, filter) && (!s || `${x.full_name} ${x.email} ${x.country ?? ""}`.toLowerCase().includes(s)));
  }, [students, q, filter]);

  if (!students) return <Spinner />;
  const complete = students.filter((s) => docProgress(s).done >= docProgress(s).total).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">My students</h1>
          <p className="text-sm text-slate-500">Everyone you added{agent?.company ? ` for ${agent.company}` : ""}, and where they are now.</p>
        </div>
        <Link to={to("/agent/add")} className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-brand/90">
          <UserPlus className="h-4 w-4" /> Add a student
        </Link>
      </div>

      <StatStrip
        items={[
          { icon: UsersRound, label: "Students", value: students.length, onClick: () => setFilter("all") },
          { icon: FileCheck2, label: "Documents complete", value: complete, sub: `${students.length - complete} still missing`, onClick: () => setFilter("docs") },
          { icon: CalendarCheck, label: "Call booked", value: students.filter((s) => matches(s, "booked")).length, onClick: () => setFilter("booked") },
          { icon: GraduationCap, label: "Interviewed", value: students.filter((s) => s.status === "interviewed").length, tone: "text-emerald-600", onClick: () => setFilter("interviewed") },
        ]}
      />

      {students.length === 0 ? (
        <Card>
          <div className="space-y-3 px-6 py-10 text-center">
            <UserPlus className="mx-auto h-10 w-10 text-brand" />
            <h2 className="text-lg font-black">Add your first student</h2>
            <p className="mx-auto max-w-md text-sm text-slate-500">
              Enter their name, email, nationality and the programme they want. Then upload their documents — we take it from there and you can follow every step here.
            </p>
            <Link to={to("/agent/add")} className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-bold text-white">
              <UserPlus className="h-4 w-4" /> Add a student
            </Link>
          </div>
        </Card>
      ) : (
        <Card>
          <div className="space-y-3 px-4 py-4 sm:px-5">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[12rem] flex-1">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input className="field !ps-9" placeholder="Search name, email or country" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search students" />
              </label>
              <div className="flex flex-wrap gap-1.5">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    onClick={() => setFilter(f.key)}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${filter === f.key ? "bg-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {shown.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No students match.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {shown.map((s) => {
                  const p = docProgress(s);
                  const stage = studentStage(s);
                  return (
                    <li key={s.id}>
                      <Link to={to(`/agent/students/${s.id}`)} className="grid gap-2 rounded-xl px-2 py-3 transition hover:bg-slate-50 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.3fr)_auto_auto] sm:items-center sm:gap-4">
                        <span className="min-w-0">
                          <span className="block truncate font-bold text-navy">{s.full_name}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {s.email}
                            {s.country ? ` · ${s.country}` : ""}
                          </span>
                        </span>
                        <span className="truncate text-sm text-slate-600">{programmeOf(s)}</span>
                        <ProgressBar done={p.done} total={p.total} />
                        <span className={`w-fit rounded-full px-2.5 py-1 text-xs font-bold ${stage.tone}`}>{stage.label}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- add a student

const ADD_ERRORS: Record<string, string> = {
  ALREADY_YOURS: "You already added this student — find them in My students.",
  ALREADY_REGISTERED: "This student is already registered with Outreach. Contact us if they should be linked to you.",
  EMAIL_INVALID: "Please enter a valid email address.",
  NAME_REQUIRED: "Please enter the student's full name.",
  PROGRAMME_REQUIRED: "Please choose a programme.",
  NOT_AGENT: "Your agent access is paused. Please contact Outreach.",
};

export function AgentAddStudent() {
  const { reload, preview, to } = useAgent();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [country, setCountry] = useState("");
  const [phone, setPhone] = useState("");
  const [type, setType] = useState<(typeof PROGRAMME_TYPES)[number]["value"] | "">("");
  const [field, setField] = useState("");
  const [note, setNote] = useState("");
  const [callAt, setCallAt] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const chosen = PROGRAMME_TYPES.find((p) => p.value === type);
  const academic = chosen?.path === "higher_education";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving || preview) return;
    if (!country) return setError("Please choose the student's nationality.");
    if (!chosen) return setError("Please choose a programme.");
    if (academic && !field) return setError("Please choose the field of study.");
    setError("");
    setSaving(true);
    const { data: id, error } = await supabase.rpc("agent_add_student", {
      p_full_name: name,
      p_email: email,
      p_country: COUNTRIES.find((c) => c.code === country)?.name ?? country,
      p_study_path: chosen.path,
      p_course: academic ? field : "course" in chosen ? chosen.course : "",
      p_whatsapp: phone,
      p_note: note,
      p_level: academic ? chosen.value : null,
    });
    if (error) {
      setSaving(false);
      const code = Object.keys(ADD_ERRORS).find((k) => error.message.includes(k));
      return setError(code ? ADD_ERRORS[code] : error.code === "23505" ? ADD_ERRORS.ALREADY_REGISTERED : error.message);
    }
    // The student is saved; book the call too when a time was chosen.
    const callError = callAt ? await bookCall(id as string, callAt) : null;
    setSaving(false);
    await reload();
    navigate(to(`/agent/students/${id}?new=1${callAt ? (callError ? "&call=failed" : "&call=1") : ""}`));
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <BackLink />
      <Card>
        <form onSubmit={submit} className="space-y-5 px-5 py-6 sm:px-7">
          <div>
            <h1 className="text-2xl font-black">Add a student</h1>
            <p className="text-sm text-slate-500">Next you can upload their documents. You can follow their progress in My students.</p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" id="s-name">
              <input id="s-name" required className="field" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} placeholder="As written in the passport" />
            </Field>
            <Field label="Email" id="s-email">
              <input id="s-email" type="email" required className="field" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@email.com" />
            </Field>
            <Field label="Nationality" id="s-country">
              <CountryPicker id="s-country" value={country} onChange={setCountry} countries={COUNTRIES} searchPlaceholder="Search country" />
            </Field>
            <Field label="WhatsApp (optional)" id="s-phone">
              <input id="s-phone" type="tel" className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+234 801 234 5678" />
            </Field>
          </div>

          <div>
            <p className="label">Programme</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PROGRAMME_TYPES.map((p) => (
                <button
                  type="button"
                  key={p.value}
                  onClick={() => {
                    setType(p.value);
                    setField("");
                  }}
                  aria-pressed={type === p.value}
                  className={`rounded-xl border-2 px-4 py-3 text-left text-sm font-bold transition ${
                    type === p.value ? "border-brand bg-brand/5 text-brand" : "border-slate-100 text-navy hover:border-brand/30"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {academic && (
            <Field label="Field of study" id="s-field">
              <select id="s-field" required className="field" value={field} onChange={(e) => setField(e.target.value)}>
                <option value="">Choose…</option>
                {FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field label="Note for Outreach (optional)" id="s-note">
            <textarea id="s-note" rows={3} className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="English level, preferred start date, anything we should know…" />
          </Field>

          <div className="space-y-2 rounded-2xl border-2 border-brand/15 p-4">
            <p className="flex items-center gap-2 font-black">
              <CalendarCheck className="h-5 w-5 text-brand" /> Free call with Outreach
            </p>
            <p className="text-sm text-slate-500">Choose the date and time for the student's free 20-minute call. You can also do this later.</p>
            <CallTimePicker value={callAt} onChange={setCallAt} />
            {callAt && (
              <button type="button" onClick={() => setCallAt("")} className="text-xs font-bold text-slate-500 hover:text-navy">
                Book later instead
              </button>
            )}
          </div>

          {error && <Alert>{error}</Alert>}
          <Button type="submit" loading={saving} disabled={preview}>
            <UserPlus className="h-4 w-4" /> {callAt ? "Add student, book the call and upload documents" : "Add student and upload documents"}
          </Button>
        </form>
      </Card>
    </div>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label}
      </label>
      {children}
    </div>
  );
}

function BackLink() {
  const { to } = useAgent();
  return (
    <Link to={to("/agent")} className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-500 hover:text-brand">
      <ArrowLeft className="h-4 w-4" /> My students
    </Link>
  );
}

// ---------------------------------------------------------------- one student

export function AgentStudentPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const { students, reload, userId, preview } = useAgent();
  const [docs, setDocs] = useState<DocumentRow[] | null>(null);
  const s = students?.find((x) => x.id === id);

  const loadDocs = useCallback(async () => {
    if (!id) return;
    const { data } = await supabase.from("documents").select("*").eq("consultation_id", id).order("created_at");
    setDocs((data ?? []) as DocumentRow[]);
  }, [id]);

  useEffect(() => {
    loadDocs();
  }, [loadDocs]);

  if (!students) return <Spinner />;
  if (!s)
    return (
      <div className="space-y-4">
        <BackLink />
        <Alert>This student isn't in your list.</Alert>
      </div>
    );

  const types = documentTypesFor(s.study_path);
  const known = new Set(types.map((t) => t.key));
  const other = (docs ?? []).filter((d) => !d.doc_type || !known.has(d.doc_type));
  const p = requiredProgress(s, docs ?? []);
  const stage = studentStage(s);
  const onChange = () => {
    loadDocs();
    reload();
  };

  const steps = [
    { label: "Added", done: true },
    { label: `Documents ${p.done}/${p.total}`, done: p.done >= p.total },
    { label: "Call booked", done: s.call_status === "confirmed" || s.status === "interviewed" },
    { label: "Interviewed", done: s.status === "interviewed" },
  ];

  return (
    <div className="space-y-5">
      <BackLink />
      {params.has("new") && (
        <Alert tone="success">
          {s.full_name} was added.{" "}
          {params.get("call") === "1"
            ? "Their call time is booked and awaiting confirmation from Outreach."
            : "Choose a time for their free call below."}{" "}
          Then upload their documents — the required ones first.
        </Alert>
      )}
      {params.get("call") === "failed" && <Alert>The student was added, but the call time couldn't be booked. Please choose another time below.</Alert>}

      <Card>
        <div className="space-y-4 px-5 py-6 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="truncate text-2xl font-black">{s.full_name}</h1>
              <p className="text-sm text-slate-500">
                {programmeOf(s)}
                {s.country ? ` · ${s.country}` : ""} · added {formatSlot(s.created_at, { hour: undefined, minute: undefined, month: "short" })}
              </p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${stage.tone}`}>{stage.label}</span>
          </div>
          <div className="flex flex-wrap gap-2 text-sm">
            <a href={`mailto:${s.email}`} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 font-bold text-slate-600 hover:bg-slate-200">
              <Mail className="h-4 w-4" /> {s.email}
            </a>
            {s.whatsapp && (
              <a href={waLink(s.whatsapp.replace(/\D/g, ""))} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 font-bold text-emerald-700 hover:bg-emerald-100">
                <MessageCircle className="h-4 w-4" /> {s.whatsapp}
              </a>
            )}
          </div>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {steps.map((step, i) => (
              <li key={step.label} className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${step.done ? "bg-emerald-50 text-emerald-700" : "bg-slate-50 text-slate-500"}`}>
                {step.done ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <Circle className="h-4 w-4 shrink-0" />}
                <span className="truncate">
                  {i + 1}. {step.label}
                </span>
              </li>
            ))}
          </ol>
          {s.call_status === "confirmed" && s.preferred_call_at && s.status !== "interviewed" && (
            <p className="rounded-xl bg-brand/5 px-3 py-2 text-sm text-navy">
              <CalendarCheck className="me-1.5 inline h-4 w-4 text-brand" />
              Free call with Outreach on <strong>{formatSlot(s.preferred_call_at, { weekday: "long", month: "long" })}</strong> (your time).
            </p>
          )}
        </div>
      </Card>

      <StudentCall s={s} preview={preview} onBooked={reload} />

      <Card>
        <div className="space-y-4 px-5 py-6 sm:px-7">
          <div>
            <h2 className="text-lg font-black">Documents</h2>
            <p className="text-sm text-slate-500">PDF or photo, up to 10 MB each. Files the student uploads themselves show here too.</p>
          </div>
          {!docs ? (
            <Spinner />
          ) : (
            <ul className={`space-y-3 ${preview ? "pointer-events-none" : ""}`} aria-disabled={preview}>
              {types.map((type) => (
                <DocumentSlot key={type.key} type={type} files={docs.filter((d) => d.doc_type === type.key)} c={s} userId={userId} onChange={onChange} />
              ))}
              <DocumentSlot type={{ key: "other", label: "", hint: "", required: false }} files={other} c={s} userId={userId} onChange={onChange} />
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- account

export function AgentAccount() {
  const { agent } = useAgent();
  return (
    <div className="max-w-3xl space-y-5">
      {agent && (
        <Card>
          <div className="space-y-1 px-5 py-5 text-sm sm:px-7">
            <h2 className="text-lg font-black">Your agent details</h2>
            <p>
              <strong>{agent.full_name}</strong>
              {agent.company ? ` · ${agent.company}` : ""}
            </p>
            <p className="text-slate-500">
              {agent.email}
              {agent.phone ? ` · ${agent.phone}` : ""}
              {agent.country ? ` · ${agent.country}` : ""}
            </p>
            <p className="pt-1 text-xs text-slate-400">To change these details, reply to your welcome email or write to study@outreachrecruitment.net.</p>
          </div>
        </Card>
      )}
      <AccountSettings />
    </div>
  );
}
