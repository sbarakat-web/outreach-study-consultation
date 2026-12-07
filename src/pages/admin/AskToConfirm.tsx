import { useEffect, useState } from "react";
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

/** "Tuesday, 8 December at 13:00" in the given time zone. */
const dayAndTime = (iso: string, timeZone: string) => {
  const d = new Date(iso);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone }).format(d);
  return `${part({ weekday: "long" })}, ${part({ day: "numeric", month: "long" })} at ${part({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
};

/** The call in the candidate's own country; null in Malta, or when their local time isn't certain. */
function countryTime(c: Consultation, iso: string) {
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
  const { session } = useAuth();
  const me = session?.user.email?.toLowerCase() ?? "";
  const [sender, setSender] = useState<string | null>(SENDERS[me] ?? null);
  const [open, setOpen] = useState(false);
  // null = the standard message; text once the sender edits it.
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [emailFailed, setEmailFailed] = useState(false);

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

  // A new time makes an edited message wrong.
  useEffect(() => setEdited(null), [at]);

  const text = edited ?? confirmRequestText(c, at, sender ?? "");
  const subject = "Please confirm your appointment with Outreach Recruitment";
  const past = new Date(at).getTime() < Date.now();
  const askedAt = c.tracking?.confirm_asked_at;

  const send = async () => {
    // Opened inside the click, so the browser doesn't block it; filled once the email has gone.
    const waTab = c.whatsapp ? window.open("about:blank", "_blank") : null;
    setBusy(true);
    setMsg(null);
    setEmailFailed(false);
    const r = await notifyCandidate("ask-confirm", c.id, at, { subject, message: text.trim() });
    const error = await functionError(r.error, r.data);
    setBusy(false);
    // The time changed or was confirmed meanwhile: this message would be wrong, so send nothing.
    if (error?.includes("(409)")) {
      fillTab(waTab, null);
      setMsg({ tone: "error", text: error.replace(" (409)", "") });
      return onSent();
    }
    fillTab(waTab, c.whatsapp ? waLink(c.whatsapp, text.trim()) : null);
    const wa = !c.whatsapp ? "No WhatsApp number on this lead." : waTab ? "WhatsApp is open — press send there." : "WhatsApp was blocked by the browser: use the WhatsApp button below.";
    if (r.data?.ok) {
      setMsg({ tone: "success", text: `Email sent to ${c.email}. ${wa}` });
      onSent();
    } else {
      setEmailFailed(true);
      setMsg({
        tone: "error",
        text: `The email was NOT sent: ${error?.includes("Unknown type") ? "the email service needs its update (deploy “notify”)" : error ?? "the email provider refused it"}. ${wa}`,
      });
    }
  };

  return (
    <section className="space-y-3 rounded-2xl bg-brand/[0.04] p-4 ring-1 ring-brand/20">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-black text-navy">Ask the candidate to confirm</p>
          <p className="text-xs text-slate-500">
            {past ? "This time has passed — choose a new time first." : askedAt ? `Last emailed ${new Date(askedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}` : "Sends an email, then opens WhatsApp with the same message."}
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
            <Button loading={busy} onClick={send} disabled={!text.trim()}>
              <Send className="h-4 w-4" /> {c.whatsapp ? "Send email & open WhatsApp" : "Send email"}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>Close</Button>
          </div>
        </>
      )}
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      {msg && (
        <div className="flex flex-wrap gap-4 text-xs font-bold text-brand">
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
