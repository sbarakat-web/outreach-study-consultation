import { useCallback, useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarClock, Plus, Send, Users, X } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { STATUSES } from "../../../lib/options";
import { Alert, Button, Card, Spinner } from "../../../components/ui";
import { SpamPanel } from "./Preview";
import { useTemplates } from "./Templates";
import { loadSettings, type MarketingSettings } from "./shared";

interface Segment {
  preset?: "all_leads" | "with_account" | "all" | "no_call" | "docs_missing";
  statuses?: string[];
  country?: string;
  course?: string;
}
interface Campaign {
  id: string;
  name: string;
  template_id: string | null;
  subject_a: string;
  subject_b: string | null;
  topic: "news" | "deadlines";
  segment: Segment;
  scheduled_at: string | null;
  local_morning: boolean;
  status: "draft" | "scheduled" | "sending" | "sent" | "cancelled";
  recipients: number;
  created_at: string;
  sent_at: string | null;
}
interface SendRow {
  campaign_id: string;
  variant: "a" | "b";
  status: string;
  opened_at: string | null;
  clicked_at: string | null;
  unsubscribed_at: string | null;
  email: string;
}

const PRESETS = [
  { value: "all_leads", label: "All leads — candidates + imported contacts (Google Sheet, Boosting, invites)" },
  { value: "with_account", label: "Candidates with an account (signed up on the platform)" },
  { value: "all", label: "Candidates only (filled in the form)" },
  { value: "no_call", label: "Applied, no call booked yet" },
  { value: "docs_missing", label: "Interviewed, documents missing" },
] as const;

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) : "—");
const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

function stats(rows: SendRow[]) {
  const sent = rows.filter((r) => r.status === "sent");
  return {
    sent: sent.length,
    opened: sent.filter((r) => r.opened_at).length,
    clicked: sent.filter((r) => r.clicked_at).length,
    unsubscribed: rows.filter((r) => r.unsubscribed_at).length,
  };
}

/** Every send row, in pages of 1000 (the API's maximum per request), so big campaigns count right. */
async function allSends() {
  const out: SendRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase
      .from("marketing_sends")
      .select("campaign_id, variant, status, opened_at, clicked_at, unsubscribed_at, email")
      .order("id")
      .range(from, from + 999);
    out.push(...((data as SendRow[] | null) ?? []));
    if (!data || data.length < 1000) return out;
  }
}

export function Campaigns() {
  const [campaigns, setCampaigns] = useState<Campaign[] | null>(null);
  const [sends, setSends] = useState<SendRow[]>([]);
  const [accounts, setAccounts] = useState<Set<string>>(new Set());
  // Direct link: ?tab=campaigns&new=1&template=<template id> opens the form with that template chosen.
  const [linked] = useState(() => new URLSearchParams(window.location.search));
  const [creating, setCreating] = useState(linked.get("new") === "1");
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  const load = useCallback(async () => {
    const [c, s, users] = await Promise.all([
      supabase.from("marketing_campaigns").select("*").order("created_at", { ascending: false }),
      allSends(),
      supabase.from("consultations").select("email, user_id"),
    ]);
    // Single "please confirm your appointment" emails from a lead are not campaigns.
    setCampaigns(((c.data as (Campaign & { segment?: { kind?: string } | null })[]) ?? []).filter((x) => !["ask_confirm", "follow_up", "support"].includes(x.segment?.kind ?? "")));
    setSends(s);
    setAccounts(new Set(((users.data ?? []) as { email: string; user_id: string | null }[]).filter((u) => u.user_id).map((u) => u.email)));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!campaigns) return <Spinner />;

  const cancel = async (c: Campaign) => {
    if (!confirm(`Cancel “${c.name}”? Emails not sent yet will be dropped.`)) return;
    await supabase.functions.invoke("marketing-campaign", { body: { action: "cancel", campaignId: c.id } });
    load();
  };

  return (
    <div className="space-y-4">
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {creating ? (
        <NewCampaign
          initialTemplate={linked.get("template") ?? ""}
          initialAudience={linked.get("audience") === "with_account" ? "with_account" : "all_leads"}
          onClose={() => setCreating(false)}
          onDone={(text) => {
            setCreating(false);
            setMsg({ tone: "success", text });
            load();
          }}
        />
      ) : (
        <Button onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" /> New campaign
        </Button>
      )}

      {campaigns.length === 0 ? (
        <p className="py-10 text-center text-sm text-slate-500">No campaigns yet.</p>
      ) : (
        <ul className="space-y-3">
          {campaigns.map((c) => {
            const rows = sends.filter((s) => s.campaign_id === c.id);
            const all = stats(rows);
            const a = stats(rows.filter((r) => r.variant === "a"));
            const b = stats(rows.filter((r) => r.variant === "b"));
            const created = rows.filter((r) => r.status === "sent" && accounts.has(r.email)).length;
            return (
              <li key={c.id}>
                <Card>
                  <div className="space-y-4 px-5 py-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-black text-navy">{c.name}</h3>
                        <p className="text-xs text-slate-500">
                          {c.status === "scheduled" ? `Scheduled ${fmt(c.scheduled_at)}${c.local_morning ? " · each candidate's 9:00" : ""}` : c.status === "sent" ? `Sent ${fmt(c.sent_at)}` : c.status} · {c.recipients} recipients
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${c.status === "sent" ? "bg-emerald-50 text-emerald-700" : c.status === "cancelled" ? "bg-slate-100 text-slate-500" : "bg-sky-50 text-sky-700"}`}>{c.status}</span>
                        {["scheduled", "sending"].includes(c.status) && (
                          <button onClick={() => cancel(c)} className="text-xs font-bold text-brand-red hover:underline">
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                    <Bars
                      items={[
                        { label: "Sent", value: all.sent, of: c.recipients || all.sent },
                        { label: "Opened", value: all.opened, of: all.sent },
                        { label: "Clicked", value: all.clicked, of: all.sent },
                        { label: "Has account", value: created, of: all.sent },
                        { label: "Unsubscribed", value: all.unsubscribed, of: all.sent, bad: true },
                      ]}
                    />
                    <CampaignPeople campaignId={c.id} />
                    {c.subject_b && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {[
                          { v: "A", subject: c.subject_a, s: a },
                          { v: "B", subject: c.subject_b, s: b },
                        ].map((x) => {
                          const win = pct(x.s.opened, x.s.sent) > pct((x.v === "A" ? b : a).opened, (x.v === "A" ? b : a).sent);
                          return (
                            <div key={x.v} className={`rounded-xl p-3 text-xs ring-1 ${win ? "bg-emerald-50 ring-emerald-200" : "bg-mist ring-slate-200"}`}>
                              <p className="font-bold text-navy">
                                Subject {x.v} {win && "· winner"}
                              </p>
                              <p className="truncate text-slate-500">{x.subject}</p>
                              <p className="mt-1 text-slate-600">
                                Opened {pct(x.s.opened, x.s.sent)}% · Clicked {pct(x.s.clicked, x.s.sent)}% ({x.s.sent} sent)
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

interface PersonRow {
  id: string;
  email: string;
  full_name: string | null;
  consultation_id: string | null;
  status: string;
  sent_at: string | null;
  opened_at: string | null;
  open_count: number;
  clicked_at: string | null;
  click_count: number;
  unsubscribed_at: string | null;
  consultations: { full_name: string } | null;
}
type PeopleFilter = "clicked" | "opened" | "not_opened" | "all";

/** Who opened and who clicked one campaign, person by person (with a CSV download). */
function CampaignPeople({ campaignId }: { campaignId: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [filter, setFilter] = useState<PeopleFilter>("clicked");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const out: PersonRow[] = [];
    // Pages of 1000 (the API's maximum per request).
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase
        .from("marketing_sends")
        .select("id, email, full_name, consultation_id, status, sent_at, opened_at, open_count, clicked_at, click_count, unsubscribed_at, consultations(full_name)")
        .eq("campaign_id", campaignId)
        .order("clicked_at", { ascending: false, nullsFirst: false })
        .order("opened_at", { ascending: false, nullsFirst: false })
        .range(from, from + 999);
      out.push(...((data as unknown as PersonRow[] | null) ?? []));
      if (!data || data.length < 1000) break;
    }
    setRows(out);
  }, [campaignId]);
  useEffect(() => {
    if (open) load();
  }, [open, load]);

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
        <Users className="h-3.5 w-3.5" /> See who opened and who clicked
      </button>
    );

  const sent = (rows ?? []).filter((r) => r.status === "sent");
  const groups: Record<PeopleFilter, PersonRow[]> = {
    clicked: sent.filter((r) => r.clicked_at),
    opened: sent.filter((r) => r.opened_at || r.clicked_at),
    not_opened: sent.filter((r) => !r.opened_at && !r.clicked_at),
    all: rows ?? [],
  };
  const name = (r: PersonRow) => r.consultations?.full_name ?? r.full_name ?? "";
  const needle = q.trim().toLowerCase();
  const shown = groups[filter].filter((r) => !needle || r.email.includes(needle) || name(r).toLowerCase().includes(needle));
  const label: Record<PeopleFilter, string> = { clicked: "Clicked", opened: "Opened", not_opened: "Not opened", all: "Everyone" };

  const csv = () => {
    const cell = (v: string | number | null) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Name", "Email", "Lead", "Status", "Sent", "Opened", "Opens", "Clicked", "Clicks", "Unsubscribed"].map(cell).join(","),
      ...shown.map((r) =>
        [name(r), r.email, r.consultation_id ? "Candidate" : "Imported contact", r.status, r.sent_at, r.opened_at, r.open_count, r.clicked_at, r.click_count, r.unsubscribed_at].map(cell).join(","),
      ),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `campaign-${label[filter].toLowerCase().replace(" ", "-")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-3 rounded-xl bg-mist p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        {(Object.keys(label) as PeopleFilter[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`rounded-full px-3 py-1 text-xs font-bold ${filter === k ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
          >
            {label[k]} {rows ? groups[k].length : "…"}
          </button>
        ))}
        <input className="field ml-auto !w-48 !py-1 text-xs" placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" onClick={csv} disabled={!shown.length} className="text-xs font-bold text-brand hover:underline disabled:opacity-40">CSV</button>
        <button type="button" onClick={() => load()} className="text-xs font-bold text-slate-500 hover:text-navy">Refresh</button>
        <button type="button" onClick={() => setOpen(false)} className="text-xs font-bold text-slate-500 hover:text-navy">Hide</button>
      </div>
      {!rows ? (
        <Spinner />
      ) : shown.length === 0 ? (
        <p className="py-3 text-center text-xs text-slate-500">Nobody here yet.</p>
      ) : (
        <div className="max-h-96 overflow-auto rounded-lg bg-white ring-1 ring-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2">Lead</th>
                <th className="px-3 py-2">Opened</th>
                <th className="px-3 py-2">Clicked</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.slice(0, 500).map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2">
                    {r.consultation_id ? (
                      <a href={`/admin?lead=${r.consultation_id}`} target="_blank" rel="noreferrer" className="font-bold text-navy hover:text-brand hover:underline">{name(r) || r.email}</a>
                    ) : (
                      <span className="font-bold text-navy">{name(r) || r.email}</span>
                    )}
                    <span className="block text-slate-500">{r.email} · {r.consultation_id ? "Candidate" : "Imported contact"}{r.status !== "sent" ? ` · ${r.status}` : ""}{r.unsubscribed_at ? " · unsubscribed" : ""}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{r.opened_at ? <>{fmt(r.opened_at)}{r.open_count > 1 && <span className="text-slate-400"> · {r.open_count}×</span>}</> : "—"}</td>
                  <td className="px-3 py-2 text-slate-600">{r.clicked_at ? <strong className="text-emerald-700">{fmt(r.clicked_at)}{r.click_count > 1 && <span className="font-normal text-slate-400"> · {r.click_count}×</span>}</strong> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > 500 && <p className="px-3 py-2 text-center text-xs text-slate-500">Showing 500 of {shown.length}. Search, or download the CSV for everyone.</p>}
        </div>
      )}
    </div>
  );
}

/** Small horizontal bar chart: share of the base for each metric. */
function Bars({ items }: { items: { label: string; value: number; of: number; bad?: boolean }[] }) {
  return (
    <div className="space-y-1.5" aria-label="Campaign results">
      {items.map((i) => (
        <div key={i.label} className="grid grid-cols-[6.5rem_1fr_4.5rem] items-center gap-2 text-xs">
          <span className="text-slate-500">{i.label}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <span className={`block h-full rounded-full ${i.bad ? "bg-brand-red/70" : "bg-brand"}`} style={{ width: `${pct(i.value, i.of)}%` }} />
          </span>
          <span className="text-right font-bold text-navy">
            {i.value} <span className="font-normal text-slate-400">{pct(i.value, i.of)}%</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function NewCampaign({ initialTemplate = "", initialAudience = "all_leads", onClose, onDone }: { initialTemplate?: string; initialAudience?: "all_leads" | "with_account"; onClose: () => void; onDone: (msg: string) => void }) {
  const { templates } = useTemplates();
  const [settings, setSettings] = useState<MarketingSettings | null>(null);
  const [name, setName] = useState("");
  const [templateId, setTemplateId] = useState(initialTemplate);
  const [subjectA, setSubjectA] = useState("");
  const [abTest, setAbTest] = useState(false);
  const [subjectB, setSubjectB] = useState("");
  const [segment, setSegment] = useState<Segment>({ preset: initialAudience, statuses: [] });
  const [when, setWhen] = useState<"now" | "later">("now");
  const [at, setAt] = useState("");
  const [localMorning, setLocalMorning] = useState(true);
  const [count, setCount] = useState<{ count: number; sample: string[]; candidates?: number; contacts?: number } | null>(null);
  const [needsSql, setNeedsSql] = useState(false);
  // Audiences counted and queued in the database (no edge function needed).
  const allLeads = segment.preset === "all_leads" || segment.preset === "with_account";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    loadSettings().then(setSettings);
  }, []);
  const template = useMemo(() => templates?.find((t) => t.id === templateId) ?? null, [templates, templateId]);
  useEffect(() => {
    if (template) {
      setSubjectA(template.subject);
      if (!name) setName(template.name ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [template]);

  // Live audience size
  useEffect(() => {
    const id = setTimeout(async () => {
      if (segment.preset === "all_leads" || segment.preset === "with_account") {
        const { data, error } = await supabase.rpc("campaign_all_leads_count", { p_topic: template?.topic ?? "news", p_preset: segment.preset });
        setNeedsSql(error?.code === "PGRST202");
        return setCount(data?.count !== undefined ? data : null);
      }
      setNeedsSql(false);
      const { data } = await supabase.functions.invoke("marketing-campaign", { body: { action: "count", segment, topic: template?.topic ?? "news" } });
      setCount(data?.count !== undefined ? data : null);
    }, 400);
    return () => clearTimeout(id);
  }, [segment, template]);

  const send = async () => {
    setError("");
    if (!template) return setError("Choose a template.");
    if (!subjectA.trim()) return setError("Add a subject.");
    if (abTest && !subjectB.trim()) return setError("Add subject B or turn off the A/B test.");
    if (when === "later" && !at) return setError("Choose when to send.");
    if (!confirm(`Send “${name || template.name}” to ${count?.count ?? "?"} candidates${when === "later" ? " at the scheduled time" : ""}?`)) return;
    setBusy(true);
    const { data: camp, error: e1 } = await supabase
      .from("marketing_campaigns")
      .insert({
        name: name.trim() || template.name || "Campaign",
        template_id: template.id,
        subject_a: subjectA.trim(),
        subject_b: abTest ? subjectB.trim() : null,
        topic: template.topic,
        segment: allLeads ? { preset: segment.preset } : segment,
        scheduled_at: when === "later" ? new Date(at).toISOString() : null,
        local_morning: localMorning,
      })
      .select("id")
      .single();
    if (e1 || !camp) {
      setBusy(false);
      return setError(e1?.message ?? "Could not create the campaign");
    }
    if (allLeads) {
      // Queued in the database; the every-minute sender sends them (about 200 a minute).
      const { data: n, error: e3 } = await supabase.rpc("queue_campaign_all_leads", { p_campaign: camp.id });
      setBusy(false);
      if (e3) {
        await supabase.from("marketing_campaigns").delete().eq("id", camp.id).eq("status", "draft");
        return setError(e3.code === "PGRST202" ? "Run the audience SQL file first (link under the audience)." : e3.message.includes("NO_RECIPIENTS") ? "No leads match this audience." : e3.message);
      }
      return onDone(`${n} recipients · ${when === "later" || localMorning ? "scheduled" : "sending now (about 200 a minute)"}.`);
    }
    const { data, error: e2 } = await supabase.functions.invoke("marketing-campaign", { body: { action: "send", campaignId: camp.id } });
    setBusy(false);
    if (e2 || data?.error) return setError(data?.error ?? e2?.message ?? "Could not send");
    onDone(`${data.recipients} recipients · ${data.sentNow} sent now${data.scheduled ? ` · ${data.scheduled} scheduled` : ""}.`);
  };

  if (!templates) return <Spinner />;
  return (
    <Card>
      <div className="space-y-5 px-5 py-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-black">New campaign</h2>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Template</span>
            <select className="field" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Choose…</option>
              {templates.filter((t) => !t.is_system).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Campaign name</span>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. October intake" />
          </label>
        </div>

        <div className="space-y-2">
          <label className="block">
            <span className="label">Subject{abTest ? " A" : ""}</span>
            <input className="field" value={subjectA} onChange={(e) => setSubjectA(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-brand" checked={abTest} onChange={(e) => setAbTest(e.target.checked)} /> A/B test a second subject (half get each; compare opens)
          </label>
          {abTest && <input className="field" placeholder="Subject B" value={subjectB} onChange={(e) => setSubjectB(e.target.value)} />}
        </div>

        <fieldset className="space-y-2 rounded-xl bg-mist p-4">
          <legend className="flex items-center gap-1.5 text-sm font-black">
            <Users className="h-4 w-4 text-brand" /> Audience
          </legend>
          <select className="field" value={segment.preset} onChange={(e) => setSegment({ ...segment, preset: e.target.value as Segment["preset"] })}>
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          {!allLeads && (
          <>
          <div className="flex flex-wrap gap-1.5">
            {STATUSES.map((s) => {
              const on = segment.statuses?.includes(s.value);
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setSegment({ ...segment, statuses: on ? segment.statuses!.filter((x) => x !== s.value) : [...(segment.statuses ?? []), s.value] })}
                  className={`rounded-full px-3 py-1 text-xs font-bold ${on ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input className="field" placeholder="Country contains… e.g. Morocco" value={segment.country ?? ""} onChange={(e) => setSegment({ ...segment, country: e.target.value })} />
            <input className="field" placeholder="Course contains… e.g. Business" value={segment.course ?? ""} onChange={(e) => setSegment({ ...segment, course: e.target.value })} />
          </div>
          </>
          )}
          <p className="text-sm">
            <strong>{count?.count ?? "…"}</strong> {segment.preset === "all_leads" ? "leads" : "candidates"} match
            {segment.preset === "all_leads" && count?.candidates !== undefined && <span className="text-slate-500"> ({count.candidates} candidates + {count.contacts} imported contacts)</span>}
            {count?.sample.length ? <span className="text-slate-500"> — {count.sample.join(", ")}{count.count > count.sample.length ? "…" : ""}</span> : null}
            <span className="block text-xs text-slate-400">Unsubscribed people and those who opted out of this type of email are excluded automatically{allLeads ? "; each email address gets it only once" : ""}.</span>
            {needsSql && (
              <a className="block text-xs font-bold text-brand hover:underline" target="_blank" rel="noreferrer" href="https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261224100000_start_2027_template_account_audience.sql">
                This audience needs one SQL file to be run first — open it
              </a>
            )}
          </p>
        </fieldset>

        <fieldset className="space-y-2 rounded-xl bg-mist p-4">
          <legend className="flex items-center gap-1.5 text-sm font-black">
            <CalendarClock className="h-4 w-4 text-brand" /> When
          </legend>
          <div className="flex gap-2">
            {(["now", "later"] as const).map((w) => (
              <button key={w} type="button" onClick={() => setWhen(w)} className={`rounded-md px-3 py-1.5 text-sm font-bold ${when === w ? "bg-brand text-white" : "bg-white ring-1 ring-slate-200"}`}>
                {w === "now" ? "Send now" : "Schedule"}
              </button>
            ))}
          </div>
          {when === "later" && <input type="datetime-local" className="field w-auto" value={at} onChange={(e) => setAt(e.target.value)} />}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-brand" checked={localMorning} onChange={(e) => setLocalMorning(e.target.checked)} /> Deliver at 9:00 in each candidate’s own time zone
          </label>
        </fieldset>

        {template && settings && <SpamPanel subject={subjectA} blocks={template.blocks} settings={settings} />}

        <Button loading={busy} onClick={send} className="w-full">
          {when === "later" || localMorning ? <CalendarClock className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          {when === "later" ? "Schedule campaign" : localMorning ? "Send at each candidate's 9:00" : "Send now"}
        </Button>
        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <BarChart3 className="h-3.5 w-3.5" /> Opens, clicks and unsubscribes appear on the campaign card.
        </p>
      </div>
    </Card>
  );
}
