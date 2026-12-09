import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, Mail, MessageCircle, Send, UserRoundX } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { waLink } from "../../lib/options";
import type { Consultation } from "../../lib/types";
import { Alert, Button } from "../../components/ui";
import { fillTab } from "./calls";
import { countryTime, dayAndTime, useSenderName } from "./AskToConfirm";

export type FollowUpKind = "booked_unconfirmed" | "not_booked";

const SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261209120000_follow_up_email.sql";

const KINDS: { kind: FollowUpKind; label: string; hint: string; Icon: typeof Send }[] = [
  { kind: "booked_unconfirmed", label: "Booked, not confirmed", hint: "They chose a time but never replied to confirm it", Icon: CalendarClock },
  { kind: "not_booked", label: "Contacted, not booked", hint: "We already spoke to them, but they haven't booked a call", Icon: UserRoundX },
];

const QUEUE_ERRORS: Record<string, string> = {
  UNSUBSCRIBED: "this candidate unsubscribed from our automatic emails",
  ALREADY_QUEUED: "a follow-up email to this candidate is already on its way",
  NO_EMAIL: "this lead has no email address",
  NOT_ALLOWED: "only admins can send it",
};

interface SentRow {
  id: string;
  status: string;
  sent_at: string | null;
  created_at: string;
  error: string | null;
  marketing_campaigns: { segment: { type?: FollowUpKind } | null } | null;
}

const firstName = (c: Consultation) => c.full_name.trim().split(/\s+/)[0];
const signOff = (sender: string) => ["Kind regards,", ...(sender ? [sender] : []), "Outreach Recruitment"].join("\n");

/** The standard follow-up for each case; the admin can edit everything before sending. */
export function followUpText(kind: FollowUpKind, c: Consultation, sender: string, link: string) {
  const intro = `This is ${sender || "the team"} from Outreach Recruitment.`;
  if (kind === "not_booked") {
    return {
      subject: "Your free consultation about studying in Malta",
      text: [
        `Hello ${firstName(c)},`,
        "I hope you're doing well.",
        `${intro} We were recently in touch about your plans to study in Malta${c.desired_course ? ` (${c.desired_course})` : ""}, and we wanted to follow up with you.`,
        "Would you like to book a free online consultation with Nikolai? He will explain the best study options for your profile, the costs and the visa process, and answer all your questions.",
        "You can choose a day and time that suits you here:",
        link,
        "Or simply reply to this message and we will arrange it for you.",
        "We look forward to hearing from you.",
        signOff(sender),
      ].join("\n\n"),
    };
  }
  const at = c.preferred_call_at ?? c.requested_call_times[0] ?? null;
  const upcoming = at && new Date(at).getTime() > Date.now();
  const local = upcoming ? countryTime(c, at) : null;
  return {
    subject: "Following up on your appointment with Outreach Recruitment",
    text: (upcoming
      ? [
          `Hello ${firstName(c)},`,
          "I hope you're doing well.",
          `${intro} We're following up on the appointment you booked with us for:`,
          [`📅 ${dayAndTime(at, "Europe/Malta")} (Malta time)`, ...(local ? [`🌍 ${local}`] : [])].join("\n"),
          "We haven't received your confirmation yet. Could you please reply to let us know that this time still works for you? If it doesn't, you can choose another day and time here:",
          link,
          "Once you confirm, we will add the meeting to our calendar with Nikolai, who will explain everything in detail and answer any questions you may have.",
          signOff(sender),
        ]
      : [
          `Hello ${firstName(c)},`,
          "I hope you're doing well.",
          `${intro} We're following up on the free consultation you booked with us. We weren't able to confirm the time with you, so please choose a new day and time that suits you here:`,
          link,
          "Or simply reply to this message and we will arrange it for you.",
          "We look forward to hearing from you.",
          signOff(sender),
        ]
    ).join("\n\n"),
  };
}

/** Lead pop-up "Follow-up" tab: preview and edit the follow-up, email it, then open WhatsApp with the same text. */
export function FollowUp({ c, defaultKind, onSent }: { c: Consultation; defaultKind: FollowUpKind; onSent: () => void }) {
  const sender = useSenderName();
  const [kind, setKind] = useState<FollowUpKind>(defaultKind);
  // null = the standard text; set once the admin edits it. Reset when switching case.
  const [subject, setSubject] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [token, setToken] = useState(c.call_confirm_token);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [emailFailed, setEmailFailed] = useState(false);
  const [needsSql, setNeedsSql] = useState(false);
  const [history, setHistory] = useState<SentRow[]>([]);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The "choose a time" link needs the lead's private booking token: create one if they have none yet.
  useEffect(() => {
    if (token) return;
    const t = crypto.randomUUID();
    supabase
      .from("consultations")
      .update({ call_confirm_token: t })
      .eq("id", c.id)
      .is("call_confirm_token", null)
      .select("call_confirm_token")
      .then(async ({ data }) => {
        if (data?.length) return alive.current && setToken(t);
        const { data: row } = await supabase.from("consultations").select("call_confirm_token").eq("id", c.id).maybeSingle();
        if (alive.current && row?.call_confirm_token) setToken(row.call_confirm_token);
      });
  }, [c.id, token]);

  const loadHistory = useCallback(async () => {
    const { data } = await supabase
      .from("marketing_sends")
      .select("id, status, sent_at, created_at, error, marketing_campaigns!inner(segment)")
      .eq("consultation_id", c.id)
      .eq("marketing_campaigns.segment->>kind", "follow_up")
      .order("created_at", { ascending: false })
      .limit(5);
    if (alive.current) setHistory((data as unknown as SentRow[] | null) ?? []);
  }, [c.id]);
  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const link = token ? `${window.location.origin}/confirm-call?t=${token}&pick=1` : `${window.location.origin}/dashboard`;
  const standard = followUpText(kind, c, sender ?? "", link);
  const finalSubject = subject ?? standard.subject;
  const finalText = text ?? standard.text;
  const onItsWay = history.some((h) => h.status === "pending" || h.status === "sending");

  const pick = (k: FollowUpKind) => {
    setKind(k);
    setSubject(null);
    setText(null);
    setMsg(null);
  };

  const send = async () => {
    // Opened inside the click, so the browser doesn't block it; filled once the email is queued.
    const waTab = c.whatsapp ? window.open("about:blank", "_blank") : null;
    setBusy(true);
    setMsg(null);
    setEmailFailed(false);
    setNeedsSql(false);
    const body = finalText.trim();
    const q = await supabase.rpc("queue_follow_up_email", { p_consultation_id: c.id, p_kind: kind, p_subject: finalSubject.trim(), p_message: body, p_sender: sender || null });
    setBusy(false);
    fillTab(waTab, c.whatsapp ? waLink(c.whatsapp, body) : null);
    const wa = !c.whatsapp ? "No WhatsApp number on this lead." : waTab ? "WhatsApp is open — press send there." : "WhatsApp was blocked by the browser: use the WhatsApp button below.";
    if (q.error) {
      const code = q.error.message ?? "";
      if (q.error.code === "PGRST202") setNeedsSql(true);
      else setEmailFailed(!code.includes("ALREADY_QUEUED"));
      const why = q.error.code === "PGRST202" ? "one SQL file must be run first (link below)" : (QUEUE_ERRORS[Object.keys(QUEUE_ERRORS).find((k) => code.includes(k)) ?? ""] ?? code);
      return setMsg({ tone: "error", text: `The email was NOT sent: ${why}. ${wa}` });
    }
    onSent(); // the comment "📨 Follow-up emailed …" was added
    follow(q.data as string, wa);
  };

  /** Queued emails leave within about a minute: wait for the real result before saying "sent". */
  const follow = async (id: string, wa: string) => {
    setMsg({ tone: "info", text: `Sending the email to ${c.email}… (about a minute). ${wa}` });
    loadHistory();
    const until = Date.now() + 150_000;
    while (alive.current && Date.now() < until) {
      await new Promise((done) => setTimeout(done, 5000));
      const { data } = await supabase.from("marketing_sends").select("status, error").eq("id", id).maybeSingle();
      if (!alive.current) return;
      if (!data || data.status === "pending" || data.status === "sending") continue;
      loadHistory();
      if (data.status === "sent") return setMsg({ tone: "success", text: `Email sent to ${c.email}. ${wa}` });
      setEmailFailed(true);
      return setMsg({ tone: "error", text: `The email was NOT sent: ${data.error ?? data.status}. ${wa}` });
    }
    if (alive.current) setMsg({ tone: "info", text: "The email is still waiting to go out. Open this lead again in a few minutes to see whether it was sent." });
  };

  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

  return (
    <section className="space-y-4">
      <div>
        <p className="text-sm font-black text-navy">Follow-up</p>
        <p className="text-xs text-slate-500">Choose the case, check and edit the message, then send it by email and WhatsApp.</p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {KINDS.map(({ kind: k, label, hint, Icon }) => (
          <button
            key={k}
            type="button"
            onClick={() => pick(k)}
            className={`flex items-start gap-3 rounded-2xl px-4 py-3 text-left ring-1 transition ${kind === k ? "bg-brand/[0.06] ring-2 ring-brand" : "bg-white ring-slate-200 hover:ring-brand/40"}`}
          >
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${kind === k ? "text-brand" : "text-slate-400"}`} />
            <span>
              <span className="block text-sm font-bold text-navy">{label}</span>
              <span className="block text-xs text-slate-500">{hint}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="space-y-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> <strong>{c.email || "No email"}</strong></span>
          <span className="inline-flex items-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> <strong>{c.whatsapp || "No WhatsApp"}</strong></span>
        </p>
        <label className="block">
          <span className="text-xs font-bold text-slate-500">Email subject</span>
          <input className="field mt-1 text-sm" value={finalSubject} onChange={(e) => setSubject(e.target.value)} />
        </label>
        <label className="block">
          <span className="text-xs font-bold text-slate-500">Message (email and WhatsApp)</span>
          <textarea rows={16} className="field mt-1 text-sm" value={finalText} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className="text-[11px] text-slate-500">In the email, the link on its own line becomes a “{kind === "not_booked" ? "Book my free consultation" : "Choose a day and time"}” button.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button loading={busy} onClick={send} disabled={!finalText.trim() || !finalSubject.trim() || !c.email || onItsWay || sender === null}>
            <Send className="h-4 w-4" /> {c.whatsapp ? "Send email & open WhatsApp" : "Send email"}
          </Button>
          {(subject !== null || text !== null) && (
            <button type="button" className="text-xs font-bold text-slate-500 hover:text-navy" onClick={() => pick(kind)}>
              Reset to the standard message
            </button>
          )}
        </div>
      </div>

      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {msg && (
        <div className="flex flex-wrap gap-4 text-xs font-bold text-brand">
          {needsSql && <a className="hover:underline" target="_blank" rel="noreferrer" href={SQL_URL}>Open the SQL file</a>}
          {emailFailed && (
            <a className="inline-flex items-center gap-1 hover:underline" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to: c.email, su: finalSubject.trim(), body: finalText.trim() })}`}>
              <Mail className="h-3.5 w-3.5" /> Send it from Gmail instead
            </a>
          )}
          {c.whatsapp && (
            <a className="inline-flex items-center gap-1 hover:underline" target="_blank" rel="noreferrer" href={waLink(c.whatsapp, finalText.trim())}>
              <MessageCircle className="h-3.5 w-3.5" /> Open WhatsApp
            </a>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-bold text-slate-500">Follow-ups sent</p>
          <ul className="divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs">
                <span className="font-bold text-navy">{KINDS.find((k) => k.kind === h.marketing_campaigns?.segment?.type)?.label ?? "Follow-up"}</span>
                <span className="text-slate-500">{when(h.sent_at ?? h.created_at)}</span>
                <span className={`rounded-full px-2 py-0.5 font-bold ${h.status === "sent" ? "bg-emerald-50 text-emerald-700" : h.status === "pending" || h.status === "sending" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-700"}`}>
                  {h.status === "sent" ? "Email sent" : h.status === "pending" || h.status === "sending" ? "Sending…" : `Not sent${h.error ? `: ${h.error}` : ""}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
