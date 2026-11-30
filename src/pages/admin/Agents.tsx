import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Briefcase, Eye, CalendarCheck, ChevronDown, FileCheck2, GraduationCap, Pause, Play, Send, Trash2, UserPlus, UsersRound } from "lucide-react";
import { functionError, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { formatSlot } from "../../lib/options";
import { COUNTRIES } from "../../lib/countries";
import { Alert, Button, Card, Spinner } from "../../components/ui";
import { CountryPicker } from "../../components/CountryPicker";
import { StatStrip } from "../../components/dash";
import { docProgress, programmeOf, studentStage, type Agent, type AgentStudent } from "../agent/AgentPortal";

const short = (iso: string) => formatSlot(iso, { hour: undefined, minute: undefined, month: "short" });

/** Super admin: add partner agents (they get a welcome email + their own dashboard) and track each agent's students. */
export function Agents() {
  const { session } = useAuth();
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [students, setStudents] = useState<AgentStudent[]>([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sending, setSending] = useState("");

  // New agent form
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [a, s] = await Promise.all([
      supabase.from("agents").select("*").order("created_at", { ascending: false }),
      supabase
        .from("consultations")
        .select("*, documents(id, doc_type, review_status)")
        .not("agent_email", "is", null)
        .order("created_at", { ascending: false }),
    ]);
    if (a.error) setError(a.error.message.includes("agents") ? "The agents table isn't set up yet — run the agents SQL in Supabase first." : a.error.message);
    setAgents((a.data ?? []) as Agent[]);
    setStudents((s.data ?? []) as AgentStudent[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const byAgent = useMemo(() => {
    const out: Record<string, AgentStudent[]> = {};
    for (const s of students) (out[s.agent_email ?? ""] ??= []).push(s);
    return out;
  }, [students]);

  const welcome = async (to: string) => {
    setSending(to);
    const { data, error } = await supabase.functions.invoke("staff-welcome", { body: { email: to, role: "agent" } });
    const failed = await functionError(error, data);
    if (!failed) {
      setSending("");
      return null;
    }
    // Backup: the standard sign-in email (link + 6-digit code) that opens their agent dashboard.
    const backup = await supabase.auth.signInWithOtp({
      email: to,
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/agent` },
    });
    setSending("");
    return backup.error ? `${failed} — and the sign-in email failed too: ${backup.error.message}` : null;
  };

  const add = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setSaving(true);
    const added = email.trim().toLowerCase();
    const { error } = await supabase.from("agents").insert({
      email: added,
      full_name: name.trim(),
      company: company.trim() || null,
      phone: phone.trim() || null,
      country: COUNTRIES.find((c) => c.code === country)?.name ?? null,
      added_by: session?.user.id,
    });
    if (error) {
      setSaving(false);
      return setError(error.code === "23505" ? "That person is already an agent." : error.message);
    }
    const mailError = await welcome(added);
    setSaving(false);
    if (mailError) setError(`${added} is now an agent, but the welcome email failed: ${mailError}`);
    else setInfo(`${name.trim()} is now an agent. We emailed ${added} a one-click link to their agent dashboard.`);
    setName("");
    setEmail("");
    setCompany("");
    setPhone("");
    setCountry("");
    load();
  };

  const toggle = async (a: Agent) => {
    const { error } = await supabase.from("agents").update({ active: !a.active }).eq("email", a.email);
    if (error) return setError(error.message);
    load();
  };

  const remove = async (a: Agent) => {
    const count = byAgent[a.email]?.length ?? 0;
    if (!confirm(`Remove agent ${a.full_name}? ${count ? `Their ${count} student(s) stay in your leads, just no longer linked to an agent.` : ""}`)) return;
    const { error } = await supabase.from("agents").delete().eq("email", a.email);
    if (error) return setError(error.message);
    load();
  };

  if (!agents) return <Spinner />;
  const interviewed = students.filter((s) => s.status === "interviewed").length;
  const docsDone = students.filter((s) => docProgress(s).done >= docProgress(s).total).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black">Agents</h1>
        <p className="text-sm text-slate-500">
          Partner agents add their own students, upload their documents and follow their progress on their own dashboard (/agent). They only see the students they added. Their students also appear in your
          leads, marked with the agent's name.
        </p>
      </div>

      <StatStrip
        items={[
          { icon: Briefcase, label: "Agents", value: agents.length, sub: `${agents.filter((a) => a.active).length} active` },
          { icon: UsersRound, label: "Students from agents", value: students.length },
          { icon: FileCheck2, label: "Documents complete", value: docsDone },
          { icon: GraduationCap, label: "Interviewed", value: interviewed, tone: "text-emerald-600" },
        ]}
      />

      <Card>
        <form onSubmit={add} className="space-y-4 px-5 py-6 sm:px-7">
          <div>
            <h2 className="text-lg font-black">Add an agent</h2>
            <p className="text-xs text-slate-500">They get an email with a one-click link to their agent dashboard. Later they sign in at /login with this email.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <input required className="field" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Agent full name" />
            <input required type="email" className="field" placeholder="agent@agency.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Agent email" />
            <input className="field" placeholder="Agency / company (optional)" value={company} onChange={(e) => setCompany(e.target.value)} aria-label="Agency" />
            <input type="tel" className="field" placeholder="Phone / WhatsApp (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} aria-label="Agent phone" />
            <CountryPicker value={country} onChange={setCountry} countries={COUNTRIES} searchPlaceholder="Search country" ariaLabel="Agent country" />
          </div>
          {error && <Alert>{error}</Alert>}
          {info && <Alert tone="success">{info}</Alert>}
          <Button type="submit" loading={saving}>
            <UserPlus className="h-4 w-4" /> Add agent and send invite
          </Button>
        </form>
      </Card>

      {agents.length === 0 ? (
        <p className="text-sm text-slate-500">No agents yet.</p>
      ) : (
        <div className="space-y-3">
          {agents.map((a) => {
            const list = byAgent[a.email] ?? [];
            const last = list[0];
            const isOpen = open === a.email;
            return (
              <Card key={a.email}>
                <div className="px-5 py-4 sm:px-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <button onClick={() => setOpen(isOpen ? null : a.email)} className="min-w-0 flex-1 text-left" aria-expanded={isOpen}>
                      <span className="flex items-center gap-2">
                        <span className="truncate text-base font-black text-navy">{a.full_name}</span>
                        {!a.active && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">Paused</span>}
                        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${isOpen ? "rotate-180" : ""}`} />
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {[a.company, a.email, a.phone, a.country].filter(Boolean).join(" · ")}
                      </span>
                    </button>
                    <span className="flex shrink-0 flex-wrap items-center gap-3 text-xs font-bold">
                      <button onClick={async () => {
                        setError("");
                        setInfo("");
                        const e = await welcome(a.email);
                        if (e) setError(e);
                        else setInfo(`Invite sent again to ${a.email}.`);
                      }} disabled={sending === a.email} className="inline-flex items-center gap-1 text-brand hover:underline disabled:opacity-50">
                        <Send className="h-3.5 w-3.5" /> {sending === a.email ? "Sending…" : "Resend invite"}
                      </button>
                      <Link to={`/agent?as=${encodeURIComponent(a.email)}`} className="inline-flex items-center gap-1 text-navy hover:text-brand">
                        <Eye className="h-3.5 w-3.5" /> View as agent
                      </Link>
                      <button onClick={() => toggle(a)} className="inline-flex items-center gap-1 text-slate-500 hover:text-navy">
                        {a.active ? <><Pause className="h-3.5 w-3.5" /> Pause</> : <><Play className="h-3.5 w-3.5" /> Activate</>}
                      </button>
                      <button aria-label={`Remove ${a.full_name}`} onClick={() => remove(a)} className="text-slate-400 hover:text-brand-red">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{list.length} students</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">
                      <FileCheck2 className="me-1 inline h-3.5 w-3.5" />
                      {list.filter((s) => docProgress(s).done >= docProgress(s).total).length} docs complete
                    </span>
                    <span className="rounded-full bg-brand/10 px-2.5 py-1 text-brand">
                      <CalendarCheck className="me-1 inline h-3.5 w-3.5" />
                      {list.filter((s) => s.call_status === "confirmed").length} calls booked
                    </span>
                    <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{list.filter((s) => s.status === "interviewed").length} interviewed</span>
                    <span className="px-1 py-1 font-normal text-slate-400">
                      {last ? `Last student added ${short(last.created_at)}` : `Agent since ${short(a.created_at)}`}
                    </span>
                  </div>

                  {isOpen && (
                    <div className="mt-4 overflow-x-auto">
                      {list.length === 0 ? (
                        <p className="text-sm text-slate-500">No students yet.</p>
                      ) : (
                        <table className="w-full min-w-[40rem] text-left text-sm">
                          <thead className="text-xs uppercase tracking-wide text-slate-400">
                            <tr>
                              <th className="py-2 pe-3 font-bold">Student</th>
                              <th className="py-2 pe-3 font-bold">Programme</th>
                              <th className="py-2 pe-3 font-bold">Documents</th>
                              <th className="py-2 pe-3 font-bold">Stage</th>
                              <th className="py-2 font-bold">Added</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {list.map((s) => {
                              const p = docProgress(s);
                              const stage = studentStage(s);
                              return (
                                <tr key={s.id}>
                                  <td className="py-2 pe-3">
                                    <Link to={`/admin?lead=${s.id}`} className="font-bold text-navy hover:text-brand">
                                      {s.full_name}
                                    </Link>
                                    <span className="block text-xs text-slate-500">
                                      {s.email}
                                      {s.country ? ` · ${s.country}` : ""}
                                    </span>
                                  </td>
                                  <td className="py-2 pe-3 text-slate-600">{programmeOf(s)}</td>
                                  <td className={`py-2 pe-3 text-xs font-bold ${p.done >= p.total ? "text-emerald-700" : "text-slate-500"}`}>
                                    {p.done}/{p.total}
                                  </td>
                                  <td className="py-2 pe-3">
                                    <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${stage.tone}`}>{stage.label}</span>
                                  </td>
                                  <td className="py-2 text-xs text-slate-500">{short(s.created_at)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
