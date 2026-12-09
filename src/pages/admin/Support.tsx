import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, ExternalLink, Inbox, MessagesSquare, RotateCcw, Search, Send } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { SUPPORT_SQL_URL, chatTime, teamPhoto, type SupportMessage, type SupportThread } from "../../lib/support";
import { Card, Spinner } from "../../components/ui";

type Row = SupportThread & { consultations: { full_name: string; email: string; country: string | null; whatsapp: string | null } | null };
type Filter = "open" | "unread" | "closed" | "all";

/** Admin → Support: every candidate conversation from the dashboard chat, with replies sent from here. */
export function Support() {
  const [threads, setThreads] = useState<Row[] | null>(null);
  const [missingSql, setMissingSql] = useState(false);
  const [filter, setFilter] = useState<Filter>("open");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(window.location.search).get("thread"));

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("support_threads")
      .select("*, consultations(full_name, email, country, whatsapp)")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(500);
    setMissingSql(!!error && (error.code === "42P01" || error.code === "PGRST205" || error.message.includes("support_threads")));
    setThreads((data as Row[] | null) ?? []);
  }, []);

  useEffect(() => {
    load();
    const channel = supabase
      .channel("support-admin")
      .on("postgres_changes", { event: "*", schema: "public", table: "support_threads" }, () => load())
      .subscribe();
    const poll = setInterval(load, 30_000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(poll);
    };
  }, [load]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (threads ?? []).filter((t) => {
      if (filter === "open" && t.status !== "open") return false;
      if (filter === "closed" && t.status !== "closed") return false;
      if (filter === "unread" && !t.unread_admin) return false;
      if (!needle) return true;
      return [t.consultations?.full_name, t.consultations?.email, t.last_message].some((v) => (v ?? "").toLowerCase().includes(needle));
    });
  }, [threads, filter, q]);

  const current = threads?.find((t) => t.id === openId) ?? null;
  const counts = {
    open: threads?.filter((t) => t.status === "open").length ?? 0,
    unread: threads?.filter((t) => t.unread_admin > 0).length ?? 0,
    closed: threads?.filter((t) => t.status === "closed").length ?? 0,
    all: threads?.length ?? 0,
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-black text-navy">
          <MessagesSquare className="h-6 w-6 text-brand" /> Support
        </h1>
        <p className="text-sm text-slate-500">Messages candidates send from the chat in their dashboard. Your reply appears in their chat straight away, and they get an email about it if they don't read it within 2 minutes.</p>
      </div>
      {missingSql && <SetupSql onDone={load} />}
      <Card>
        <div className="grid min-h-[70vh] md:grid-cols-[320px_1fr]">
          <div className={`flex min-h-0 flex-col border-slate-200 md:border-r ${current ? "hidden md:flex" : "flex"}`}>
            <div className="space-y-2 border-b border-slate-200 p-3">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["open", "Open"],
                    ["unread", "Unread"],
                    ["closed", "Closed"],
                    ["all", "All"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilter(k)}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold ${filter === k ? "bg-brand text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                  >
                    {label} {counts[k]}
                  </button>
                ))}
              </div>
              <label className="relative block">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input className="field !pl-9 text-sm" placeholder="Search name, email or message" value={q} onChange={(e) => setQ(e.target.value)} />
              </label>
            </div>
            {!threads ? (
              <Spinner />
            ) : shown.length === 0 ? (
              <div className="grid flex-1 place-items-center p-8 text-center text-sm text-slate-500">
                <span>
                  <Inbox className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                  No conversations here.
                </span>
              </div>
            ) : (
              <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto md:max-h-[70vh]">
                {shown.map((t) => (
                  <li key={t.id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(t.id)}
                      className={`flex w-full gap-3 px-4 py-3 text-left transition ${t.id === openId ? "bg-brand/[0.06]" : "hover:bg-slate-50"}`}
                    >
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand/10 font-black text-brand">{(t.consultations?.full_name ?? "?")[0]}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-sm ${t.unread_admin ? "font-black text-navy" : "font-bold text-slate-700"}`}>{t.consultations?.full_name ?? "Unknown lead"}</span>
                          {t.last_message_at && <span className="shrink-0 text-[11px] text-slate-400">{chatTime(t.last_message_at)}</span>}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className={`min-w-0 flex-1 truncate text-xs ${t.unread_admin ? "font-bold text-navy" : "text-slate-500"}`}>
                            {t.last_sender === "admin" && "You: "}
                            {t.last_message}
                          </span>
                          {t.unread_admin > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-red px-1 text-[11px] font-bold text-white">{t.unread_admin}</span>}
                          {t.status === "closed" && <span className="text-[10px] font-bold uppercase text-slate-400">Closed</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className={`min-h-0 flex-col ${current ? "flex" : "hidden md:flex"}`}>
            {current ? (
              <Conversation key={current.id} t={current} onBack={() => setOpenId(null)} onChanged={load} />
            ) : (
              <div className="grid flex-1 place-items-center p-8 text-center text-sm text-slate-500">
                <span>
                  <MessagesSquare className="mx-auto mb-2 h-10 w-10 text-slate-300" />
                  Choose a conversation.
                </span>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function Conversation({ t, onBack, onChanged }: { t: Row; onBack: () => void; onChanged: () => void }) {
  const [messages, setMessages] = useState<SupportMessage[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("support_messages").select("*").eq("thread_id", t.id).order("created_at").limit(1000);
    setMessages((data as SupportMessage[] | null) ?? []);
  }, [t.id]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`support-admin-${t.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: `thread_id=eq.${t.id}` }, (p) =>
        setMessages((list) => (list?.some((m) => m.id === (p.new as SupportMessage).id) ? list : [...(list ?? []), p.new as SupportMessage])),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [t.id, t.last_message_at, load]);

  useEffect(() => {
    if (t.unread_admin > 0) supabase.rpc("support_mark_read", { p_thread: t.id }).then(onChanged);
  }, [t.id, t.unread_admin, onChanged]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages?.length]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    setError("");
    const { data, error: err } = await supabase.rpc("support_reply", { p_thread: t.id, p_body: body });
    setBusy(false);
    if (err) return setError(err.message);
    setDraft("");
    const m = data as SupportMessage;
    setMessages((list) => (list?.some((x) => x.id === m.id) ? list : [...(list ?? []), m]));
    onChanged();
  };

  const setStatus = async (status: "open" | "closed") => {
    await supabase.rpc("support_set_status", { p_thread: t.id, p_status: status });
    onChanged();
  };

  const lead = t.consultations;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-3">
        <button type="button" onClick={onBack} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 md:hidden" aria-label="Back">
          <ArrowLeft className="h-5 w-5" />
        </button>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-black text-navy">{lead?.full_name ?? "Unknown lead"}</span>
          <span className="block truncate text-xs text-slate-500">
            {lead?.email}
            {lead?.country ? ` · ${lead.country}` : ""}
          </span>
        </span>
        <Link to={`/admin?lead=${t.consultation_id}`} className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
          <ExternalLink className="h-3.5 w-3.5" /> Open lead
        </Link>
        {t.status === "open" ? (
          <button type="button" onClick={() => setStatus("closed")} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-100">
            <CheckCircle2 className="h-3.5 w-3.5" /> Mark solved
          </button>
        ) : (
          <button type="button" onClick={() => setStatus("open")} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600 hover:bg-slate-200">
            <RotateCcw className="h-3.5 w-3.5" /> Reopen
          </button>
        )}
      </div>
      <div ref={listRef} className="min-h-[300px] flex-1 space-y-3 overflow-y-auto bg-slate-50 px-4 py-4 md:max-h-[60vh]">
        {!messages ? (
          <Spinner />
        ) : (
          messages.map((m) => {
            const mine = m.sender === "admin";
            const photo = mine ? teamPhoto(m.author_name) : null;
            return (
              <div key={m.id} className={`flex items-end gap-2 ${mine ? "justify-end" : ""}`}>
                {!mine && <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/10 text-xs font-black text-brand">{(lead?.full_name ?? "?")[0]}</span>}
                <div className={`flex max-w-[75%] flex-col ${mine ? "items-end" : ""}`}>
                  <span className="mb-0.5 px-1 text-[11px] font-bold text-slate-500">{mine ? m.author_name ?? "Team" : lead?.full_name.split(" ")[0]}</span>
                  <div className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${mine ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-white text-navy shadow-sm ring-1 ring-slate-200"}`}>{m.body}</div>
                  <span className="mt-0.5 px-1 text-[10px] text-slate-400">{chatTime(m.created_at)}</span>
                </div>
                {mine && (photo ? <img src={photo} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" /> : <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-black text-white">{(m.author_name ?? "T")[0]}</span>)}
              </div>
            );
          })
        )}
      </div>
      <form onSubmit={send} className="border-t border-slate-200 p-3">
        {error && <p className="mb-2 text-xs font-bold text-brand-red">{error}</p>}
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            maxLength={4000}
            placeholder={`Reply to ${lead?.full_name.split(" ")[0] ?? "the candidate"}… (Enter to send, Shift+Enter for a new line)`}
            className="max-h-40 min-h-[52px] flex-1 resize-y rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none focus:border-brand focus:bg-white"
          />
          <button type="submit" disabled={!draft.trim() || busy} aria-label="Send reply" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand text-white transition hover:bg-brand/90 disabled:opacity-40">
            <Send className="h-5 w-5" />
          </button>
        </div>
      </form>
    </>
  );
}

const RAW_SQL = "https://raw.githubusercontent.com/sbarakat-web/outreach-study-consultation/main/supabase/migrations/20261209200000_support_chat.sql";
const SQL_EDITOR = "https://supabase.com/dashboard/project/qkcdjqrtwzqflrrxdgqw/sql/new";

/** One-time setup: copy the SQL, open the Supabase SQL editor, paste, Run — then check again here. */
function SetupSql({ onDone }: { onDone: () => void }) {
  const [copied, setCopied] = useState<"" | "ok" | "fail">("");
  const copy = async () => {
    try {
      const sql = await (await fetch(RAW_SQL, { cache: "no-store" })).text();
      await navigator.clipboard.writeText(sql);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
  };
  return (
    <div className="space-y-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-black">One-time setup: the support chat needs its database tables (about 1 minute)</p>
      <ol className="list-decimal space-y-2 pl-5">
        <li>
          <button type="button" onClick={copy} className="rounded-full bg-brand px-3 py-1 text-xs font-bold text-white hover:bg-brand/90">
            1 · Copy the SQL
          </button>{" "}
          {copied === "ok" && <span className="font-bold text-emerald-700">Copied ✓</span>}
          {copied === "fail" && (
            <span>
              Could not copy automatically: <a className="font-bold underline" href={SUPPORT_SQL_URL} target="_blank" rel="noreferrer">open the file</a>, select all (Ctrl/Cmd + A) and copy.
            </span>
          )}
        </li>
        <li>
          <a href={SQL_EDITOR} target="_blank" rel="noreferrer" className="rounded-full bg-brand px-3 py-1 text-xs font-bold text-white hover:bg-brand/90">
            2 · Open the Supabase SQL editor
          </a>{" "}
          — paste (Ctrl/Cmd + V) and click <strong>Run</strong>. You should see “Success. No rows returned”.
        </li>
        <li>
          <button type="button" onClick={onDone} className="rounded-full bg-white px-3 py-1 text-xs font-bold text-brand ring-1 ring-brand/30 hover:bg-brand/5">
            3 · Check again
          </button>{" "}
          — this message disappears when it worked.
        </li>
      </ol>
    </div>
  );
}
