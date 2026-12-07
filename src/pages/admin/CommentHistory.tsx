import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { supabase } from "../../lib/supabase";

interface Entry {
  id: number;
  old_text: string | null;
  new_text: string | null;
  changed_by: string | null;
  changed_at: string;
  before_history: boolean;
}

const SQL_URL = "https://github.com/sbarakat-web/outreach-study-consultation/raw/main/supabase/migrations/20261207100000_comment_history.sql";
const NAMES: Record<string, string> = {
  "sbarakat@outreachrecruitment.net": "Soufiane",
  "jsalinas@outreachrecruitment.net": "Jeraldin",
  "ncalleja@outreachrecruitment.net": "Nikolai",
};
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

/** What to show for a change: only the new part when text was added at the end, otherwise the whole comment. */
export function describeChange(e: Pick<Entry, "old_text" | "new_text" | "before_history">) {
  if (e.before_history) return { label: "Earlier comment", style: "bg-slate-100 text-slate-600", text: e.new_text ?? "", previous: null };
  if (!e.old_text) return { label: "Added", style: "bg-emerald-100 text-emerald-800", text: e.new_text ?? "", previous: null };
  if (!e.new_text) return { label: "Removed", style: "bg-rose-100 text-rose-800", text: "", previous: e.old_text };
  const extra = e.new_text.startsWith(e.old_text) ? e.new_text.slice(e.old_text.length) : "";
  if (/^\s*\n/.test(extra)) return { label: "Follow-up", style: "bg-brand/10 text-brand", text: extra.trim(), previous: null };
  return { label: "Edited", style: "bg-amber-100 text-amber-800", text: e.new_text, previous: e.old_text };
}

/** Every change to the lead's comment, newest first, with who and when. `current` reloads it after a save. */
export function CommentHistory({ consultationId, current }: { consultationId: string; current: string | null }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [error, setError] = useState<"" | "setup" | "load">("");

  useEffect(() => {
    let live = true;
    supabase
      .from("comment_history")
      .select("id, old_text, new_text, changed_by, changed_at, before_history")
      .eq("consultation_id", consultationId)
      .order("id", { ascending: false })
      .limit(200)
      .then(({ data, error }) => {
        if (!live) return;
        setError(!error ? "" : ["42P01", "PGRST205"].includes(error.code) ? "setup" : "load");
        setEntries((data as Entry[]) ?? []);
      });
    return () => {
      live = false;
    };
  }, [consultationId, current]);

  useEffect(() => {
    let live = true;
    supabase
      .from("staff_profiles")
      .select("email, display_name")
      .then(({ data }) => live && setNames(Object.fromEntries((data ?? []).filter((p) => p.display_name).map((p) => [p.email, p.display_name]))));
    return () => {
      live = false;
    };
  }, []);

  const who = (email: string | null) => (email ? names[email] ?? NAMES[email] ?? email : "System");

  return (
    <section className="border-t border-slate-100 pt-5">
      <h3 className="flex items-center gap-2 text-sm font-extrabold text-navy">
        <History className="h-4 w-4 text-brand" /> History
        {!!entries?.length && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">{entries.length}</span>}
      </h3>
      {error === "setup" ? (
        <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          History isn't switched on yet. Run{" "}
          <a href={SQL_URL} target="_blank" rel="noreferrer" className="font-bold underline">this SQL</a> once in the{" "}
          <a href="https://supabase.com/dashboard/project/qkcdjqrtwzqflrrxdgqw/sql/new" target="_blank" rel="noreferrer" className="font-bold underline">Supabase SQL editor</a>.
        </p>
      ) : error === "load" ? (
        <p className="mt-2 text-sm text-brand-red">The history couldn't be loaded. Close this lead and open it again.</p>
      ) : !entries ? (
        <p className="mt-2 text-sm text-slate-400">Loading…</p>
      ) : !entries.length ? (
        <p className="mt-2 text-sm text-slate-500">No comments yet. Each comment you save will appear here with its date and time.</p>
      ) : (
        <ol className="mt-3 space-y-4 border-l-2 border-slate-100 pl-4">
          {entries.map((e) => {
            const d = describeChange(e);
            return (
              <li key={e.id} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-brand" aria-hidden />
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                  <span className={`rounded-full px-2 py-0.5 font-bold ${d.style}`}>{d.label}</span>
                  {e.before_history ? (
                    <span>Written before history was switched on</span>
                  ) : (
                    <>
                      <time dateTime={e.changed_at} className="font-bold text-navy">{when(e.changed_at)}</time>
                      <span>by {who(e.changed_by)}</span>
                    </>
                  )}
                </p>
                {d.text && <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-700">{d.text}</p>}
                {d.previous && (
                  <details className="mt-1 text-sm">
                    <summary className="cursor-pointer text-xs font-bold text-brand">Show previous version</summary>
                    <p className="mt-1 whitespace-pre-line break-words rounded-lg bg-slate-50 px-3 py-2 text-slate-500">{d.previous}</p>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
