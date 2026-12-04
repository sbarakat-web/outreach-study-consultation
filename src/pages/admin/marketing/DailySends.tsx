import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, CheckCircle2, Eye, MousePointerClick, Pause, Pencil, Play, Send, Square, Users } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { Alert, Button, Card, Spinner } from "../../../components/ui";
import { useTemplates } from "./Templates";

const DEFAULT_TEMPLATE = "story-king";

interface DripCampaign {
  id: string;
  name: string;
  template_id: string | null;
  subject_a: string;
  status: "draft" | "scheduled" | "sending" | "sent" | "cancelled";
  recipients: number;
  created_at: string;
  segment: { drip?: { per_day: number; paused?: boolean } };
}
interface SendRow {
  campaign_id: string;
  status: string;
  send_after: string;
  sent_at: string | null;
  opened_at: string | null;
  clicked_at: string | null;
}

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(new Date(iso)) : "—");
const maltaDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Malta" }).format(new Date(iso));
// "{name}, meet King…" → "Meet King…": a subject that also reads well before first names are available.
const plainSubject = (s: string) => {
  const t = s.replace(/^\{name(\|[^}]*)?\},?\s*/i, "");
  return t ? t[0].toUpperCase() + t.slice(1) : s;
};

/**
 * Daily sends: one template to everyone in Account invitations, a fixed number of emails a day, starting today.
 * It is a normal campaign underneath (opens, clicks, unsubscribes tracked; sent by the every-minute sender).
 */
export function DailySends({ onEditTemplate }: { onEditTemplate: (id: string) => void }) {
  const { templates } = useTemplates();
  const [campaigns, setCampaigns] = useState<DripCampaign[] | null>(null);
  const [sends, setSends] = useState<SendRow[]>([]);
  const [audience, setAudience] = useState<number | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [perDay, setPerDay] = useState(80);
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("marketing_campaigns").select("id, name, template_id, subject_a, status, recipients, created_at, segment").not("segment->drip", "is", null).order("created_at", { ascending: false });
    if (error) setError(error.message);
    const list = (data as DripCampaign[]) ?? [];
    setCampaigns(list);
    if (list.length) {
      const { data: rows } = await supabase.from("marketing_sends").select("campaign_id, status, send_after, sent_at, opened_at, clicked_at").in("campaign_id", list.map((c) => c.id)).limit(20000);
      setSends((rows as SendRow[]) ?? []);
    }
    const { data: n, error: e2 } = await supabase.rpc("drip_audience_count");
    if (e2) setError(/drip_audience_count/.test(e2.message) ? "Run the Daily sends SQL in Supabase first (supabase/migrations/20261204170000_daily_sends.sql)." : e2.message);
    else setAudience(n as number);
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  // Default to the King story once templates are loaded.
  useEffect(() => {
    if (!templates || templateId) return;
    const t = templates.find((x) => x.id === DEFAULT_TEMPLATE) ?? templates[0];
    if (t) {
      setTemplateId(t.id);
      setSubject(plainSubject(t.subject));
    }
  }, [templates, templateId]);

  const template = templates?.find((t) => t.id === templateId);
  const days = audience && perDay > 0 ? Math.ceil(audience / perDay) : 0;

  const start = async () => {
    if (!template || !audience) return;
    if (!window.confirm(`Send "${template.name}" to ${audience} people from Account invitations, ${perDay} a day (about ${days} day${days === 1 ? "" : "s"}), starting now?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    const { data, error } = await supabase.rpc("drip_start", { p_template: template.id, p_per_day: perDay, p_subject: subject, p_name: `Daily · ${template.name}` });
    setBusy(false);
    if (error) return setError(error.message);
    setNotice(`Started: ${(data as { recipients: number }).recipients} people, ${perDay} a day. The first emails go out within a few minutes.`);
    load();
  };

  const act = async (fn: "drip_pause" | "drip_schedule" | "drip_stop", c: DripCampaign, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError("");
    const { error } = await supabase.rpc(fn, { p_campaign: c.id });
    if (error) setError(error.message);
    load();
  };

  const setRate = async (c: DripCampaign) => {
    const v = Number(window.prompt("Emails per day", String(c.segment.drip?.per_day ?? 80)));
    if (!v || v < 1 || v > 500) return;
    const { error } = await supabase.rpc("drip_set_rate", { p_campaign: c.id, p_per_day: Math.round(v) });
    if (error) setError(error.message);
    load();
  };

  const byCampaign = useMemo(() => {
    const today = maltaDay(new Date().toISOString());
    const m = new Map<string, { sent: number; today: number; pending: number; opened: number; clicked: number; failed: number; next: string | null }>();
    for (const s of sends) {
      const x = m.get(s.campaign_id) ?? { sent: 0, today: 0, pending: 0, opened: 0, clicked: 0, failed: 0, next: null };
      if (s.status === "sent") {
        x.sent++;
        if (s.sent_at && maltaDay(s.sent_at) === today) x.today++;
        if (s.opened_at) x.opened++;
        if (s.clicked_at) x.clicked++;
      } else if (s.status === "pending" || s.status === "sending") {
        x.pending++;
        if (!s.send_after.startsWith("infinity") && (!x.next || s.send_after < x.next)) x.next = s.send_after;
      } else if (s.status === "failed") x.failed++;
      m.set(s.campaign_id, x);
    }
    return m;
  }, [sends]);

  if (!campaigns || !templates) return <Spinner />;
  const running = campaigns.filter((c) => c.status === "sending");

  return (
    <div className="space-y-6">
      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card>
        <div className="space-y-4 p-5">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-navy">
              <CalendarClock className="h-5 w-5 text-brand" /> Send a template to Account invitations, every day
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Everyone in <strong>Account invitations</strong> gets this email once, a fixed number a day, starting today. Skipped automatically: Boosting contacts, unsubscribed, failed emails, and people who already created an account or applied / booked.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-500">Template</span>
              <span className="flex gap-2">
                <select
                  className="field"
                  value={templateId}
                  onChange={(e) => {
                    setTemplateId(e.target.value);
                    const t = templates.find((x) => x.id === e.target.value);
                    if (t) setSubject(plainSubject(t.subject));
                  }}
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
                {template && (
                  <Button type="button" variant="ghost" onClick={() => onEditTemplate(template.id)} title="Edit this template">
                    <Pencil className="h-4 w-4" />
                  </Button>
                )}
              </span>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-500">Emails per day</span>
              <input className="field" type="number" min={1} max={500} value={perDay} onChange={(e) => setPerDay(Math.max(1, Math.min(500, Number(e.target.value) || 1)))} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-500">Subject</span>
            <input className="field" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-sm">
            <span className="flex items-center gap-2 text-slate-600">
              <Users className="h-4 w-4" />
              {audience === null ? "Counting…" : (
                <span>
                  <strong className="text-navy">{audience}</strong> people · {perDay} a day · about <strong className="text-navy">{days}</strong> day{days === 1 ? "" : "s"}
                </span>
              )}
            </span>
            <Button onClick={start} loading={busy} disabled={!template || !audience}>
              <Play className="h-4 w-4" /> Start today
            </Button>
          </div>
          {running.length > 0 && <p className="text-xs text-amber-700">A daily send is already running. Starting another one emails the same people again.</p>}
        </div>
      </Card>

      {campaigns.length > 0 && (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const x = byCampaign.get(c.id) ?? { sent: 0, today: 0, pending: 0, opened: 0, clicked: 0, failed: 0, next: null };
            const total = c.recipients || x.sent + x.pending + x.failed;
            const paused = !!c.segment.drip?.paused && c.status === "sending";
            const perDayNow = c.segment.drip?.per_day ?? 80;
            const state = c.status === "cancelled" ? "Stopped" : c.status === "sent" ? "Finished" : paused ? "Paused" : "Sending";
            const tone = state === "Sending" ? "bg-brand/10 text-brand" : state === "Finished" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600";
            return (
              <Card key={c.id}>
                <div className="space-y-3 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-black text-navy">{c.name}</p>
                      <p className="text-xs text-slate-500">“{c.subject_a}” · started {fmt(c.created_at)} · {perDayNow} a day</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-black ${tone}`}>{state}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-brand" style={{ width: `${total ? Math.round((x.sent / total) * 100) : 0}%` }} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
                    {[
                      [Send, "Sent", `${x.sent} / ${total}`],
                      [CalendarClock, "Today", `${x.today} / ${perDayNow}`],
                      [Eye, "Opened", x.opened],
                      [MousePointerClick, "Clicked", x.clicked],
                      [CheckCircle2, "Next email", state === "Sending" ? fmt(x.next) : "—"],
                    ].map(([Icon, label, value]) => {
                      const I = Icon as typeof Send;
                      return (
                        <div key={label as string} className="rounded-xl bg-slate-50 px-3 py-2">
                          <p className="flex items-center gap-1 text-[11px] font-bold text-slate-500">
                            <I className="h-3 w-3" /> {label as string}
                          </p>
                          <p className="font-black text-navy">{value as string}</p>
                        </div>
                      );
                    })}
                  </div>
                  {x.failed > 0 && <p className="text-xs text-red-600">{x.failed} could not be sent (bad address or provider error).</p>}
                  {c.status === "sending" && (
                    <div className="flex flex-wrap gap-2">
                      {paused ? (
                        <Button variant="ghost" onClick={() => act("drip_schedule", c)}>
                          <Play className="h-4 w-4" /> Resume
                        </Button>
                      ) : (
                        <Button variant="ghost" onClick={() => act("drip_pause", c)}>
                          <Pause className="h-4 w-4" /> Pause
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => setRate(c)}>
                        <Pencil className="h-4 w-4" /> Emails per day
                      </Button>
                      <Button variant="ghost" onClick={() => act("drip_stop", c, `Stop "${c.name}"? The ${x.pending} emails not sent yet are cancelled.`)}>
                        <Square className="h-4 w-4" /> Stop
                      </Button>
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
