import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, Eye, FileSpreadsheet, MailX, MousePointerClick, Pause, Pencil, Play, RefreshCw, Rocket, Save, Send, Users } from "lucide-react";
import { supabase } from "../../../lib/supabase";
import { Alert, Button, Card, Spinner } from "../../../components/ui";
import { StatStrip } from "../../../components/dash";

interface Settings {
  sheet_url: string | null;
  active: boolean;
  interval_days: number;
  max_sends: number;
  last_sync_at: string | null;
  last_sync_result: string | null;
}
interface BoostContact {
  id: string;
  full_name: string;
  email: string;
  status: string;
  send_count: number;
  last_sent_at: string | null;
  scheduled_at: string | null;
  account_created_at: string | null;
  open_count: number;
  click_count: number;
  last_opened_at: string | null;
  last_clicked_at: string | null;
  created_at: string;
}

const SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261201160000_boosting.sql";
const TEMPLATES_SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261202100000_boost_templates.sql";
const STORY_SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261204150000_story_king_template.sql";
/** The rotating Boosting emails, in order (see supabase/functions/_shared/invite.ts → BOOST_TEMPLATES). */
const BOOST_IDS = ["boost-1", "story-king", "boost-2", "boost-3"];
interface BoostTemplate {
  id: string;
  name: string | null;
  subject: string;
}
const fmt = (v: string | null) => (v ? new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(v)) : "—");
/** A click means the email was opened too, even if the image (open pixel) was blocked. */
const hasOpened = (c: BoostContact) => c.open_count > 0 || c.click_count > 0;
const hasClicked = (c: BoostContact) => c.click_count > 0;
const hasAccount = (c: BoostContact) => !!c.account_created_at || c.status === "account_created";

type Filter = "all" | "opened" | "not_opened" | "clicked" | "account" | "no_account" | "booked";
const FILTERS: { id: Filter; label: string; test: (c: BoostContact) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "opened", label: "Opened", test: hasOpened },
  { id: "not_opened", label: "Not opened", test: (c) => c.send_count > 0 && !hasOpened(c) },
  { id: "clicked", label: "Clicked", test: hasClicked },
  { id: "account", label: "Account created", test: hasAccount },
  { id: "no_account", label: "No account yet", test: (c) => !hasAccount(c) },
  { id: "booked", label: "Booked", test: (c) => c.status === "booked" },
];
const rate = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}% of leads emailed` : undefined);
const isSheetUrl = (v: string) => /docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+/.test(v);

const STATUS: Record<string, { label: string; style: string }> = {
  draft: { label: "Waiting (paused)", style: "bg-slate-100 text-slate-600" },
  queued: { label: "Sending soon", style: "bg-brand/10 text-brand" },
  sending: { label: "Sending", style: "bg-brand/10 text-brand" },
  sent: { label: "Emailed", style: "bg-blue-50 text-blue-700" },
  opened: { label: "Opened", style: "bg-violet-50 text-violet-700" },
  clicked: { label: "Clicked", style: "bg-amber-50 text-amber-700" },
  account_created: { label: "Account created ✓", style: "bg-emerald-50 text-emerald-700" },
  booked: { label: "Booked ✓ (stopped)", style: "bg-emerald-50 text-emerald-700" },
  unsubscribed: { label: "Unsubscribed", style: "bg-slate-100 text-slate-500" },
  failed: { label: "Failed", style: "bg-red-50 text-red-700" },
  cancelled: { label: "Stopped", style: "bg-slate-100 text-slate-500" },
};

/**
 * Boosting: new leads from a Google Sheet get the account invitation, then again every few days
 * until they create an account (or unsubscribe / reach the maximum).
 */
export function Boosting({ onEditTemplate }: { onEditTemplate: (id: string) => void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState({ sheet_url: "", interval_days: 3, max_sends: 10 });
  const [contacts, setContacts] = useState<BoostContact[]>([]);
  const [boostTemplates, setBoostTemplates] = useState<BoostTemplate[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<"" | "save" | "sync" | "toggle">("");
  const [filter, setFilter] = useState<Filter>("all");

  const load = useCallback(async () => {
    const [s, c, t] = await Promise.all([
      supabase.from("boost_settings").select("sheet_url, active, interval_days, max_sends, last_sync_at, last_sync_result").maybeSingle(),
      supabase
        .from("marketing_contacts")
        .select("id, full_name, email, status, send_count, last_sent_at, scheduled_at, account_created_at, open_count, click_count, last_opened_at, last_clicked_at, created_at")
        .eq("boost", true)
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase.from("marketing_email_templates").select("id, name, subject").in("id", BOOST_IDS),
    ]);
    setBoostTemplates(((t.data as BoostTemplate[]) ?? []).sort((a, b) => BOOST_IDS.indexOf(a.id) - BOOST_IDS.indexOf(b.id)));
    if (s.error) {
      setMissing(true);
      setSettings(null);
      return;
    }
    setMissing(false);
    const row = (s.data as Settings) ?? { sheet_url: null, active: false, interval_days: 3, max_sends: 10, last_sync_at: null, last_sync_result: null };
    setSettings(row);
    setForm({ sheet_url: row.sheet_url ?? "", interval_days: row.interval_days, max_sends: row.max_sends });
    setContacts((c.data as BoostContact[]) ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const count = (...st: string[]) => contacts.filter((c) => st.includes(c.status)).length;
    return {
      total: contacts.length,
      active: count("draft", "queued", "sending", "sent", "opened", "clicked"),
      stopped: count("unsubscribed", "failed", "cancelled"),
      emails: contacts.reduce((n, c) => n + (c.send_count || 0), 0),
      emailed: contacts.filter((c) => c.send_count > 0).length,
      opened: contacts.filter(hasOpened).length,
      clicked: contacts.filter(hasClicked).length,
      withAccount: contacts.filter(hasAccount).length,
    };
  }, [contacts]);

  const save = async () => {
    setError("");
    setNotice("");
    const url = form.sheet_url.trim();
    if (url && !isSheetUrl(url)) return setError("Paste the full Google Sheet link (https://docs.google.com/spreadsheets/d/…).");
    setBusy("save");
    const { error } = await supabase
      .from("boost_settings")
      .update({ sheet_url: url || null, interval_days: form.interval_days, max_sends: form.max_sends, updated_at: new Date().toISOString() })
      .eq("id", true);
    setBusy("");
    if (error) return setError(error.message);
    setNotice("Settings saved.");
    load();
  };

  const syncNow = async () => {
    setError("");
    setNotice("");
    if (!settings?.sheet_url) return setError("Save the Google Sheet link first.");
    setBusy("sync");
    try {
      const start = await supabase.rpc("boost_sync_start");
      if (start.error) return setError(start.error.message);
      // Google answers within a few seconds; check a few times.
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 2500));
        const fin = await supabase.rpc("boost_sync_finish");
        if (fin.error) return setError(fin.error.message);
        if (fin.data) {
          if (fin.data.error) setError(fin.data.error);
          else setNotice(`${fin.data.added} new lead(s) added · ${fin.data.already} already in the list · ${fin.data.has_account} already have an account${fin.data.booked ? ` · ${fin.data.booked} already booked` : ""}.`);
          return;
        }
      }
      setNotice("Google is taking a while — the result will appear here in a few minutes.");
    } finally {
      setBusy("");
      load();
    }
  };

  const toggle = async () => {
    if (!settings) return;
    setError("");
    setNotice("");
    if (!settings.active && !settings.sheet_url) return setError("Save the Google Sheet link first.");
    setBusy("toggle");
    const { error } = await supabase.from("boost_settings").update({ active: !settings.active, updated_at: new Date().toISOString() }).eq("id", true);
    if (!error && !settings.active) await supabase.rpc("boost_requeue"); // queue leads that waited while paused
    if (!error && settings.active) {
      // Pausing: emails already waiting in the queue are held back too.
      await supabase.from("marketing_contacts").update({ status: "draft", scheduled_at: null }).eq("boost", true).eq("status", "queued");
    }
    setBusy("");
    if (error) return setError(error.message);
    setNotice(settings.active ? "Boosting paused — no more emails are sent." : "Boosting is on. New leads are emailed now, then every few days until they create an account.");
    load();
  };

  if (missing)
    return (
      <Card>
        <div className="space-y-3 p-6">
          <p className="font-black text-navy">Switch on Boosting (one-time setup)</p>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>
              Open{" "}
              <a href={SQL_URL} target="_blank" rel="noreferrer" className="font-bold text-brand underline">
                this SQL file
              </a>
              , press ⌘A then ⌘C.
            </li>
            <li>
              Open the{" "}
              <a href="https://supabase.com/dashboard/project/qkcdjqrtwzqflrrxdgqw/sql/new" target="_blank" rel="noreferrer" className="font-bold text-brand underline">
                Supabase SQL editor
              </a>
              , press ⌘V and click <strong>Run</strong>.
            </li>
            <li>Come back here and refresh the page.</li>
          </ol>
        </div>
      </Card>
    );
  if (!settings) return <Spinner />;

  const visible = contacts.filter((FILTERS.find((f) => f.id === filter) ?? FILTERS[0]).test);

  const nextSend = (c: BoostContact) => {
    if (c.status === "booked") return "Stopped: already booked";
    if (["account_created", "unsubscribed", "failed", "cancelled"].includes(c.status)) return "Stopped";
    if (!settings.active) return "Paused";
    if (c.status === "queued" || c.status === "sending" || c.status === "draft") return "Within minutes";
    if (c.send_count >= settings.max_sends) return `Done (${settings.max_sends} emails)`;
    if (!c.last_sent_at) return "—";
    return fmt(new Date(new Date(c.last_sent_at).getTime() + settings.interval_days * 86400000).toISOString());
  };

  return (
    <div className="space-y-5">
      <StatStrip
        items={[
          { icon: Users, label: "Leads from the sheet", value: stats.total },
          { icon: Rocket, label: "Being boosted", value: stats.active, tone: "text-brand" },
          { icon: CheckCircle2, label: "Accounts created", value: stats.withAccount, sub: rate(stats.withAccount, stats.emailed), tone: "text-emerald-600", onClick: () => setFilter("account") },
          { icon: Send, label: "Emails sent", value: stats.emails },
          { icon: Eye, label: "Opened", value: stats.opened, sub: rate(stats.opened, stats.emailed), tone: "text-violet-600", onClick: () => setFilter("opened") },
          { icon: MousePointerClick, label: "Clicked", value: stats.clicked, sub: rate(stats.clicked, stats.emailed), tone: "text-amber-600", onClick: () => setFilter("clicked") },
          { icon: MailX, label: "Stopped", value: stats.stopped },
        ]}
      />

      {error && <Alert>{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <Card>
        <div className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-lg font-black text-navy">
                <Rocket className="h-5 w-5 text-brand" /> Boosting
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${settings.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {settings.active ? "On" : "Paused"}
                </span>
              </p>
              <p className="mt-1 max-w-2xl text-sm text-slate-600">
                Every new lead added to your Google Sheet gets boosting email 1 (invitation to create an account). If they don't create an account, they get the next
                email (the King story, then 2, then 3, then 1 again …) every <strong>{settings.interval_days} days</strong>. It stops automatically as soon as they create an account (or unsubscribe), and after at most{" "}
                <strong>{settings.max_sends} emails</strong>.
              </p>
            </div>
            <Button onClick={toggle} disabled={!!busy} variant={settings.active ? "secondary" : undefined}>
              {busy === "toggle" ? <RefreshCw className="h-4 w-4 animate-spin" /> : settings.active ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {settings.active ? "Pause boosting" : "Start boosting"}
            </Button>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1fr_auto_auto]">
            <label className="space-y-1">
              <span className="flex items-center gap-1.5 text-xs font-bold text-slate-500">
                <FileSpreadsheet className="h-3.5 w-3.5" /> Google Sheet link
              </span>
              <input
                className="field"
                placeholder="https://docs.google.com/spreadsheets/d/…/edit#gid=0"
                value={form.sheet_url}
                onChange={(e) => setForm({ ...form, sheet_url: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-500">Send again every</span>
              <select className="field" value={form.interval_days} onChange={(e) => setForm({ ...form, interval_days: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5, 7, 10, 14].map((d) => (
                  <option key={d} value={d}>
                    {d} day{d > 1 ? "s" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-xs font-bold text-slate-500">Max emails per lead</span>
              <select className="field" value={form.max_sends} onChange={(e) => setForm({ ...form, max_sends: Number(e.target.value) })}>
                {[3, 5, 7, 10, 15, 20].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={save} disabled={!!busy}>
              {busy === "save" ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Save
            </Button>
            <Button variant="secondary" onClick={syncNow} disabled={!!busy || !settings.sheet_url}>
              <RefreshCw className={`h-4 w-4 ${busy === "sync" ? "animate-spin" : ""}`} /> Check the sheet now
            </Button>
          </div>

          <BoostEmails templates={boostTemplates} intervalDays={settings.interval_days} onEdit={onEditTemplate} />

          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
            <Clock3 className="h-3.5 w-3.5" /> The sheet is checked automatically every 15 minutes while boosting is on. Last check: {fmt(settings.last_sync_at)}
            {settings.last_sync_result && <span className="font-semibold text-slate-700">· {settings.last_sync_result}</span>}
          </p>

          <div className="rounded-xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
            <p className="font-bold">How to link your Google Sheet</p>
            <ol className="mt-1 list-decimal space-y-0.5 pl-5">
              <li>
                The first row must have the column titles, with at least <strong>Email</strong> and <strong>Name</strong> (or First name / Last name).
              </li>
              <li>
                In Google Sheets click <strong>Share</strong> → General access → <strong>Anyone with the link</strong> (Viewer).
              </li>
              <li>Copy the link from the address bar (on the right tab), paste it above, click Save, then Start boosting.</li>
            </ol>
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
          {FILTERS.map((f) => {
            const n = contacts.filter(f.test).length;
            return (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${filter === f.id ? "bg-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
              >
                {f.label} · {n}
              </button>
            );
          })}
          <span className="ml-auto text-[11px] text-slate-400">Opens can be under- or over-counted (blocked images, Apple Mail privacy); clicks are reliable.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Lead</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Emails sent</th>
                <th className="px-4 py-3">Opened</th>
                <th className="px-4 py-3">Clicked</th>
                <th className="px-4 py-3">Account</th>
                <th className="px-4 py-3">Last email</th>
                <th className="px-4 py-3">Next email</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    {contacts.length === 0 ? "No leads yet. Link your sheet and click “Check the sheet now”." : "No leads match this filter."}
                  </td>
                </tr>
              ) : (
                visible.map((c) => {
                  const st = STATUS[c.status] ?? { label: c.status, style: "bg-slate-100 text-slate-600" };
                  return (
                    <tr key={c.id}>
                      <td className="px-4 py-3">
                        <p className="font-bold text-navy">{c.full_name}</p>
                        <p className="text-xs text-slate-500">{c.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${st.style}`}>{st.label}</span>
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        {c.send_count} / {settings.max_sends}
                      </td>
                      <td className="px-4 py-3">
                        <Seen yes={hasOpened(c)} count={c.open_count || (hasClicked(c) ? 1 : 0)} at={c.last_opened_at ?? c.last_clicked_at} tone="text-violet-700" />
                      </td>
                      <td className="px-4 py-3">
                        <Seen yes={hasClicked(c)} count={c.click_count} at={c.last_clicked_at} tone="text-amber-700" />
                      </td>
                      <td className="px-4 py-3">
                        {hasAccount(c) ? (
                          <span className="font-bold text-emerald-700">
                            ✓ Yes<span className="block text-xs font-normal text-slate-500">{fmt(c.account_created_at)}</span>
                          </span>
                        ) : c.status === "booked" ? (
                          <span className="text-slate-600">No · booked</span>
                        ) : (
                          <span className="text-slate-400">No</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{fmt(c.last_sent_at)}</td>
                      <td className="px-4 py-3 text-slate-600">{nextSend(c)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

/** The three rotating Boosting emails, in sending order, each editable in Templates. */
function BoostEmails({ templates, intervalDays, onEdit }: { templates: BoostTemplate[] | null; intervalDays: number; onEdit: (id: string) => void }) {
  if (!templates) return null;
  if (templates.filter((t) => t.id.startsWith("boost-")).length < 3)
    return (
      <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-bold">Add the 3 Boosting email templates (one-time)</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5">
          <li>
            Open{" "}
            <a href={TEMPLATES_SQL_URL} target="_blank" rel="noreferrer" className="font-bold underline">
              this SQL file
            </a>
            , press ⌘A then ⌘C.
          </li>
          <li>
            Open the{" "}
            <a href="https://supabase.com/dashboard/project/qkcdjqrtwzqflrrxdgqw/sql/new" target="_blank" rel="noreferrer" className="font-bold underline">
              Supabase SQL editor
            </a>
            , press ⌘V and click <strong>Run</strong>, then refresh this page.
          </li>
        </ol>
        <p className="mt-1 text-xs">Until then, every boosting email uses the Account invite template.</p>
      </div>
    );
  return (
    <div>
      <p className="text-xs font-bold uppercase tracking-wide text-slate-500">The {templates.length} boosting emails, in order (then back to the first)</p>
      {!templates.some((t) => t.id === "story-king") && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          The 2nd email “Student story — King” is not added yet: open{" "}
          <a href={STORY_SQL_URL} target="_blank" rel="noreferrer" className="font-bold underline">
            this SQL file
          </a>
          , copy it, paste it in the{" "}
          <a href="https://supabase.com/dashboard/project/qkcdjqrtwzqflrrxdgqw/sql/new" target="_blank" rel="noreferrer" className="font-bold underline">
            Supabase SQL editor
          </a>{" "}
          and click Run.
        </p>
      )}
      <ol className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {templates.map((t, i) => (
          <li key={t.id} className="flex flex-col rounded-lg border border-slate-200 p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-brand">
              Email {i + 1} · {i === 0 ? "right away" : `after ${i * intervalDays} days`}
            </p>
            <p className="mt-0.5 font-bold text-navy">{(t.name ?? "").replace(/^Boosting \d — /, "").replace(/ \(Instagram reel\)$/, "") || t.id}</p>
            <p className="line-clamp-2 flex-1 text-xs text-slate-500">{t.subject}</p>
            <button onClick={() => onEdit(t.id)} className="mt-2 inline-flex items-center gap-1.5 self-start text-sm font-bold text-brand hover:underline">
              <Pencil className="h-3.5 w-3.5" /> Edit
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "✓ 3× · 4 Dec 2026, 10:12" or "—". */
function Seen({ yes, count, at, tone }: { yes: boolean; count: number; at: string | null; tone: string }) {
  if (!yes) return <span className="text-slate-400">—</span>;
  return (
    <span className={`font-bold ${tone}`}>
      ✓ {count > 1 ? `${count}×` : "Yes"}
      <span className="block text-xs font-normal text-slate-500">{fmt(at)}</span>
    </span>
  );
}
