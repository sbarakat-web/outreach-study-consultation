import { useCallback, useEffect, useRef, useState } from "react";
import { Mail, MessageCircle, Send } from "lucide-react";
import { functionError, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { COUNTRIES, timeZonesOf } from "../../lib/countries";
import { waLink } from "../../lib/options";
import type { Consultation } from "../../lib/types";
import { Alert, Button } from "../../components/ui";
import { candidateTz, fillTab, notifyCandidate } from "./calls";

// First name candidates see, by sign-in email. Anyone else: the display name from their Settings page.
const SENDERS: Record<string, string> = {
  "sbarakat@outreachrecruitment.net": "Soufiane",
  "jsalinas@outreachrecruitment.net": "Jeraldin",
};

const SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261207140000_ask_confirm_email.sql";

const QUEUE_ERRORS: Record<string, string> = {
  UNSUBSCRIBED: "this candidate unsubscribed from our automatic emails",
  ALREADY_QUEUED: "an email to this candidate is already on its way",
  NOT_ALLOWED: "only admins can send it",
};

interface LastSend {
  id: string;
  status: string;
  sent_at: string | null;
  error: string | null;
}

/** "Tuesday, 8 December at 13:00" in the given time zone. */
export const dayAndTime = (iso: string, timeZone: string) => {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(d);
  return `${part({ weekday: "long" })}, ${part({ day: "numeric", month: "long" })} at ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
};

/** The call in the candidate's own country; null in Malta, or when their local time isn't certain. */
export function countryTime(c: Consultation, iso: string) {
  const tz = candidateTz(c);
  if (tz === "Europe/Malta") return null;
  try {
    const local = dayAndTime(iso, tz);
    const country = COUNTRIES.find((x) => x.name === c.country || x.code === c.country);
    const clocks = new Set(country ? timeZonesOf(country.code).map((z) => dayAndTime(iso, z)) : []);
    // Several time zones (e.g. United States) and only the country is known: don't guess.
    if (clocks.size > 1 && !c.tracking?.tz) return null;
    const city = tz.split("/").pop()!.replace(/_/g, " ");
    const label = country && clocks.has(local) ? (clocks.size > 1 ? `${country.name}, ${city} time` : `${country.name} time`) : `${city} time`;
    return `${local} (${label})`;
  } catch {
    return null;
  }
}

/** First name of the signed-in staff member, as candidates see it; null while loading, "" if unknown. */
export function useSenderName() {
  const { session } = useAuth();
  const me = session?.user.email?.toLowerCase() ?? "";
  const [sender, setSender] = useState<string | null>(SENDERS[me] ?? null);
  useEffect(() => {
    if (SENDERS[me]) return setSender(SENDERS[me]);
    let live = true;
    supabase
      .from("staff_profiles")
      .select("display_name")
      .eq("email", me)
      .maybeSingle()
      .then(({ data }) => live && setSender(data?.display_name?.trim().split(/\s+/)[0] ?? ""));
    return () => {
      live = false;
    };
  }, [me]);
  return sender;
}

export function confirmRequestText(c: Consultation, iso: string, sender: string) {
  const local = countryTime(c, iso);
  return [
    `Hello ${c.full_name.trim().split(/\s+/)[0]},`,
    "I hope you're doing well.",
    `This is ${sender || "the team"} from Outreach Recruitment. We noticed that you booked an appointment for:`,
    [`📅 ${dayAndTime(iso, "Europe/Malta")} (Malta time)`, ...(local ? [`🌍 ${local}`] : [])].join("\n"),
    "Could you please reply to confirm that this time works for you? We will then add the meeting to our calendar with Nikolai, who will explain everything in detail and answer any questions you may have.",
    "We look forward to your confirmation.",
    ["Kind regards,", ...(sender ? [sender] : []), "Outreach Recruitment"].join("\n"),
  ].join("\n\n");
}

/** Call awaiting confirmation: ask the candidate to confirm their time. One click emails them, then opens WhatsApp. */
export function AskToConfirm({ c, at, onSent }: { c: Consultation; at: string; onSent: () => void }) {
  const sender = useSenderName();
  const [open, setOpen] = useState(false);
  // null = the standard message; text once the sender edits it.
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success" | "info"; text: string } | null>(null);
  const [emailFailed, setEmailFailed] = useState(false);
  const [needsSql, setNeedsSql] = useState(false);
  const [last, setLast] = useState<LastSend | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The latest "please confirm" email to this lead, with its real delivery status.
  const loadLast = useCallback(async () => {
    const { data } = await supabase
      .from("marketing_sends")
      .select("id, status, sent_at, error, marketing_campaigns!inner(segment)")
      .eq("consultation_id", c.id)
      .eq("marketing_campaigns.segment->>kind", "ask_confirm")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (alive.current) setLast((data as LastSend | null) ?? null);
  }, [c.id]);
  useEffect(() => {
    loadLast();
  }, [loadLast]);

  // A new time makes an edited message wrong.
  useEffect(() => setEdited(null), [at]);

  const text = edited ?? confirmRequestText(c, at, sender ?? "");
  const subject = "Please confirm your appointment with Outreach Recruitment";
  const past = new Date(at).getTime() < Date.now();
  const askedAt = [c.tracking?.confirm_asked_at, last?.sent_at].filter(Boolean).sort().pop();
  const onItsWay = last?.status === "pending" || last?.status === "sending";

  const send = async () => {
    // Opened inside the click, so the browser doesn't block it; filled once the email has gone.
    const waTab = c.whatsapp ? window.open("about:blank", "_blank") : null;
    setBusy(true);
    setMsg(null);
    setEmailFailed(false);
    setNeedsSql(false);
    const body = text.trim();
    const r = await notifyCandidate("ask-confirm", c.id, at, { subject, message: body });
    let error = await functionError(r.error, r.data);
    let queued: string | null = null;
    // The live email service doesn't know this message yet: use the every-minute sender instead.
    if (error?.includes("Unknown type")) {
      const q = await supabase.rpc("queue_confirm_email", { p_consultation_id: c.id, p_at: at, p_subject: subject, p_message: body });
      queued = (q.data as string | null) ?? null;
      const code = q.error?.message ?? "";
      if (!q.error) error = null;
      else if (q.error.code === "PGRST202") {
        setNeedsSql(true);
        error = "one SQL file must be run first (link below)";
      } else if (code.includes("ALREADY_CONFIRMED")) error = "This call is already confirmed. (409)";
      else if (code.includes("TIME_CHANGED")) error = "The call time has changed — check the new time and send again. (409)";
      else error = QUEUE_ERRORS[Object.keys(QUEUE_ERRORS).find((k) => code.includes(k)) ?? ""] ?? code;
    }
    setBusy(false);
    // The time changed or was confirmed meanwhile: this message would be wrong, so send nothing.
    if (error?.includes("(409)")) {
      fillTab(waTab, null);
      setMsg({ tone: "error", text: error.replace(" (409)", "") });
      return onSent();
    }
    fillTab(waTab, c.whatsapp ? waLink(c.whatsapp, body) : null);
    const wa = !c.whatsapp ? "No WhatsApp number on this lead." : waTab ? "WhatsApp is open — press send there." : "WhatsApp was blocked by the browser: use the WhatsApp button below.";
    if (queued) return follow(queued, wa);
    if (r.data?.ok) {
      setMsg({ tone: "success", text: `Email sent to ${c.email}. ${wa}` });
      onSent();
    } else {
      setEmailFailed(!error?.includes("already on its way"));
      setMsg({ tone: "error", text: `The email was NOT sent: ${error ?? "the email provider refused it"}. ${wa}` });
    }
  };

  /** Queued emails leave within about a minute: wait for the real result before saying "sent". */
  const follow = async (id: string, wa: string) => {
    setMsg({ tone: "info", text: `Sending the email to ${c.email}… (about a minute). ${wa}` });
    loadLast();
    const until = Date.now() + 150_000;
    while (alive.current && Date.now() < until) {
      await new Promise((done) => setTimeout(done, 5000));
      const { data } = await supabase.from("marketing_sends").select("status, error").eq("id", id).maybeSingle();
      if (!alive.current) return;
      if (!data || data.status === "pending" || data.status === "sending") continue;
      loadLast();
      if (data.status === "sent") return setMsg({ tone: "success", text: `Email sent to ${c.email}. ${wa}` });
      setEmailFailed(true);
      return setMsg({ tone: "error", text: `The email was NOT sent: ${data.error ?? data.status}. ${wa}` });
    }
    if (alive.current) setMsg({ tone: "info", text: "The email is still waiting to go out. Open this lead again in a few minutes to see whether it was sent." });
  };

  return (
    <section className="space-y-3 rounded-2xl bg-brand/[0.04] p-4 ring-1 ring-brand/20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-navy">Ask the candidate to confirm</p>
          <p className="text-xs text-slate-500">
            {past ? "This time has passed — choose a new time first." : onItsWay ? "An email is on its way to the candidate." : last?.status === "failed" ? "The last email could not be delivered." : askedAt ? `Last emailed ${new Date(askedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "Sends an email, then opens WhatsApp with the same message."}
          </p>
        </div>
        {!open && (
          <Button onClick={() => setOpen(true)} disabled={past || sender === null}>
            <Send className="h-4 w-4" /> Email + WhatsApp
          </Button>
        )}
      </div>
      {open && !past && (
        <>
          <label className="sr-only" htmlFor="ask-confirm-text">Message</label>
          <textarea id="ask-confirm-text" rows={15} className="field text-sm" value={text} onChange={(e) => setEdited(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button loading={busy} onClick={send} disabled={!text.trim() || onItsWay}>
              <Send className="h-4 w-4" /> {c.whatsapp ? "Send email & open WhatsApp" : "Send email"}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Close</Button>
          </div>
        </>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {msg && (
        <div className="flex flex-wrap gap-4 text-xs font-bold text-brand">
          {needsSql && (
            <a className="hover:underline" target="_blank" rel="noreferrer" href={SQL_URL}>Open the SQL file</a>
          )}
          {emailFailed && (
            <a className="inline-flex items-center gap-1 hover:underline" target="_blank" rel="noreferrer" href={`https://mail.google.com/mail/?${new URLSearchParams({ view: "cm", fs: "1", to: c.email, su: subject, body: text.trim() })}`}>
              <Mail className="h-3.5 w-3.5" /> Send it from Gmail instead
            </a>
          )}
          {c.whatsapp && (
            <a className="inline-flex items-center gap-1 hover:underline" target="_blank" rel="noreferrer" href={waLink(c.whatsapp, text.trim())}>
              <MessageCircle className="h-3.5 w-3.5" /> Open WhatsApp
            </a>
          )}
        </div>
      )}
    </section>
  );
}
