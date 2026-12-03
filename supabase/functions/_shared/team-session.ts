// "Session confirmed" email for the team: Nikolai and Soufiane (TEAM_SESSION_EMAILS) plus every session presenter.
// Sent by send-reminders (every minute) for each confirmed call, once per call time (consultations.team_alert_for),
// so it goes out however the call was confirmed (admin confirm, new booked lead, Google booking) and again if moved.
// Each person gets their own one-click link (/go#k=<key>&c=<candidate>) that signs them in and opens this candidate's online session: no email code, no password. The key is new for every email;
// only its SHA-256 is stored in presenter_links, and it stops working 3 days after the call (expires_at).
import { actions, button, eyebrow, facts, layout, para, title, escape } from "./email.ts";
import { APP_URL, sendEmail } from "./call.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const TEAM = () =>
  (Deno.env.get("TEAM_SESSION_EMAILS") || "ncalleja@outreachrecruitment.net,sbarakat@outreachrecruitment.net")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
const PATHS: Record<string, string> = { english: "English course", higher_education: "Higher education" };
const SITE = { url: "https://outreachrecruitment.net", label: "outreachrecruitment.net", brand: "Outreach Recruitment — Study in Malta" };

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A personal sign-in link into this candidate's session, or null if it could not be stored. */
async function sessionLink(db: Db, email: string, c: Row) {
  const key = hex(crypto.getRandomValues(new Uint8Array(32)));
  const expires = new Date(new Date(c.preferred_call_at).getTime() + 3 * 86_400_000).toISOString();
  const { error } = await db.from("presenter_links").insert({ key_hash: await sha256(key), email, expires_at: expires });
  if (error) {
    console.error("team-session: could not create the sign-in link", error.message);
    return null;
  }
  return `${APP_URL()}/go#k=${key}&c=${c.id}`;
}

/** Email Nikolai, Soufiane and every presenter that the session is confirmed, each with a one-click link into it. */
export async function alertTeamConfirmed(db: Db, c: Row) {
  if (!c?.preferred_call_at) return 0;
  const { data: rows } = await db.from("session_presenters").select("email");
  const team = [...new Set([...TEAM(), ...(rows ?? []).map((r: { email: string }) => r.email.toLowerCase())])];
  let sent = 0;
  const malta = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Malta" }).format(
    new Date(c.preferred_call_at),
  );
  const sessionPath = `/onlinesessions?candidate=${c.id}`;
  for (const [i, to] of team.entries()) {
    if (i > 0) await pause(700); // Resend rate limit
    const open = (await sessionLink(db, to, c)) ?? `${APP_URL()}/login?next=${encodeURIComponent(sessionPath)}&email=${encodeURIComponent(to)}`;
    const result = await sendEmail({
      to,
      subject: `✅ Session confirmed: ${c.full_name} — ${malta} (Malta)`,
      html: layout(
        eyebrow("Online session confirmed") +
          title(escape(`${c.full_name} is booked`)) +
          para(`The online session is confirmed for <strong>${escape(malta)} (Malta time)</strong>. One click signs you in and opens this candidate's session, no code or password needed.`, true) +
          actions(button(open, "▶ Open the online session"), c.meeting_url ? button(c.meeting_url, "Join Google Meet", "#14123a") : "") +
          facts([
            ["When", `${malta} (Malta)`],
            ["Candidate", c.full_name],
            ["Study path", PATHS[c.study_path] ?? c.study_path],
            ["Course", c.desired_course],
            ["Country", c.country],
            ["Google Meet", c.meeting_url],
          ]) +
          para("This link is personal: please don't forward it. It works until 3 days after the session. You'll also get the usual reminder 10 minutes before.", true),
        `${c.full_name}, ${malta}: open the online session`,
        "en",
        SITE,
      ),
    });
    if (result === "sent") sent++;
    else console.error(`team-session: email to ${to} failed: ${result}`);
  }
  return sent;
}

/** Every minute: confirmed upcoming calls whose team email wasn't sent for this call time yet (claimed first). */
export async function processTeamAlerts(db: Db) {
  const now = Date.now();
  const { data: calls } = await db
    .from("consultations")
    .select("*")
    .eq("call_status", "confirmed")
    .is("call_declined_at", null)
    .gt("preferred_call_at", new Date(now).toISOString())
    .lt("preferred_call_at", new Date(now + 60 * 86_400_000).toISOString())
    .order("preferred_call_at")
    .limit(50);
  let n = 0;
  for (const c of calls ?? []) {
    if (n >= 5) break; // a few per run keeps us well inside the function time limit
    if (c.team_alert_for && new Date(c.team_alert_for).getTime() === new Date(c.preferred_call_at).getTime()) continue;
    const q = db.from("consultations").update({ team_alert_for: c.preferred_call_at }).eq("id", c.id).eq("preferred_call_at", c.preferred_call_at);
    const { data: won } = await (c.team_alert_for ? q.eq("team_alert_for", c.team_alert_for) : q.is("team_alert_for", null)).select("id");
    if (!won?.length) continue;
    await alertTeamConfirmed(db, c);
    n++;
  }
  return n;
}
