// Support chat (candidate pop-up ↔ Admin → Support): shared types and the team shown to candidates.

export interface SupportThread {
  id: string;
  consultation_id: string;
  status: "open" | "closed";
  last_message: string | null;
  last_sender: "candidate" | "admin" | null;
  last_message_at: string | null;
  unread_admin: number;
  unread_candidate: number;
  created_at: string;
}

export interface SupportMessage {
  id: string;
  thread_id: string;
  sender: "candidate" | "admin";
  author_name: string | null;
  author_email: string | null;
  body: string;
  created_at: string;
}

export const SUPPORT_TEAM = [
  { name: "Jeraldin", photo: "/team/jeraldin.jpg" },
  { name: "Nikolai", photo: "/team/nikolai.jpg" },
  { name: "Soufiane", photo: "/team/soufiane.jpg" },
];

/** Team photo for a reply's author (by first name), if we have one. */
export const teamPhoto = (name: string | null | undefined) =>
  SUPPORT_TEAM.find((p) => p.name.toLowerCase() === (name ?? "").trim().split(/\s+/)[0].toLowerCase())?.photo ?? null;

export const SUPPORT_SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261209200000_support_chat.sql";

/** "14:05" today, "Mon 14:05" this week, else "9 Dec, 14:05". */
export function chatTime(iso: string, locale?: string) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (d.toDateString() === now.toDateString()) return time;
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return `${d.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(locale, { day: "numeric", month: "short" })}, ${time}`;
}
