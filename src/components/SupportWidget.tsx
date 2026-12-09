import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight, Home, Library, MessageCircle, MessagesSquare, Search, Send, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { useI18n } from "../lib/i18n";
import { SUPPORT_TEAM, chatTime, teamPhoto, type SupportMessage, type SupportThread } from "../lib/support";
import { RESOURCES, resourceText, searchResources, type Resource } from "../lib/resources";
import { ResourceViewer } from "./ResourceViewer";
import type { Consultation } from "../lib/types";

type View = "home" | "messages";

function Avatars({ size = "h-11 w-11" }: { size?: string }) {
  return (
    <span className="flex -space-x-2.5">
      {SUPPORT_TEAM.map((p) => (
        <img key={p.name} src={p.photo} alt={p.name} title={p.name} className={`${size} rounded-full object-cover ring-2 ring-white`} />
      ))}
    </span>
  );
}

/** Candidate dashboard: "How can we help?" pop-up, a chat with the team (answered from Admin → Support). */
export function SupportWidget({ c, preview = false }: { c: Consultation; preview?: boolean }) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("home");
  const [thread, setThread] = useState<SupportThread | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<Resource | null>(null);
  const found = search.trim() ? searchResources(search) : [];
  const listRef = useRef<HTMLDivElement>(null);
  const first = c.full_name.trim().split(/\s+/)[0];
  const unread = thread?.unread_candidate ?? 0;

  const loadThread = useCallback(async () => {
    const { data } = await supabase.from("support_threads").select("*").eq("consultation_id", c.id).maybeSingle();
    setThread((data as SupportThread | null) ?? null);
    return (data as SupportThread | null) ?? null;
  }, [c.id]);

  const loadMessages = useCallback(async (threadId: string) => {
    const { data } = await supabase.from("support_messages").select("*").eq("thread_id", threadId).order("created_at").limit(500);
    setMessages((data as SupportMessage[] | null) ?? []);
  }, []);

  // Live: new replies and the unread count (with a slow poll in case the live connection drops).
  useEffect(() => {
    loadThread();
    const channel = supabase
      .channel(`support-${c.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "support_threads", filter: `consultation_id=eq.${c.id}` }, () => loadThread())
      .subscribe();
    const poll = setInterval(loadThread, 30_000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(poll);
    };
  }, [c.id, loadThread]);

  useEffect(() => {
    if (!thread?.id) return;
    loadMessages(thread.id);
    const channel = supabase
      .channel(`support-messages-${thread.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages", filter: `thread_id=eq.${thread.id}` }, (p) =>
        setMessages((list) => (list.some((m) => m.id === (p.new as SupportMessage).id) ? list : [...list, p.new as SupportMessage])),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [thread?.id, thread?.last_message_at, loadMessages]);

  // Reading the conversation marks the team's replies as read (not in admin preview).
  useEffect(() => {
    if (open && view === "messages" && thread && unread > 0 && !preview) {
      supabase.rpc("support_mark_read", { p_thread: thread.id }).then(() => loadThread());
    }
  }, [open, view, thread, unread, preview, loadThread]);

  useEffect(() => {
    if (open && view === "messages") listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [open, view, messages.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !reading && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, reading]);

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || sending || preview) return;
    setSending(true);
    setError("");
    const { data, error: err } = await supabase.rpc("support_send", { p_consultation_id: c.id, p_body: body });
    setSending(false);
    if (err) return setError(t("sup.error"));
    setDraft("");
    const m = data as SupportMessage;
    setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
    if (!thread) loadThread();
  };

  const goMessages = () => setView("messages");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("sup.open")}
        title={t("sup.open")}
        className="relative grid h-14 w-14 place-items-center rounded-full bg-brand text-white shadow-[0_8px_24px_rgba(68,45,250,0.35)] transition hover:scale-105"
      >
        {open ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
        {!open && unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-red px-1 text-[11px] font-bold text-white ring-2 ring-white">{unread}</span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("sup.title")}
          className="fixed inset-x-2 bottom-[9.5rem] top-16 z-50 flex flex-col overflow-hidden rounded-3xl bg-slate-50 shadow-2xl ring-1 ring-black/5 sm:inset-x-auto sm:right-6 sm:top-auto sm:h-[min(640px,calc(100vh-8rem))] sm:w-[380px] md:bottom-24"
        >
          {view === "home" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="bg-gradient-to-b from-brand from-55% to-slate-50 px-6 pb-20 pt-6 text-white">
                <div className="flex items-start justify-between">
                  <Avatars />
                  <button type="button" onClick={() => setOpen(false)} aria-label={t("res.close")} className="rounded-full p-1 hover:bg-white/15">
                    <X className="h-5 w-5" />
                  </button>
                </div>
                <p className="mt-10 text-2xl font-black leading-tight">
                  {t("sup.hi", { name: first })} 👋
                  <br />
                  {t("sup.help")}
                </p>
              </div>
              <div className="-mt-12 space-y-3 px-4 pb-4">
                <button type="button" onClick={goMessages} className="flex w-full items-center gap-3 rounded-2xl bg-white p-4 text-left shadow-sm ring-1 ring-slate-200 transition hover:ring-brand/40">
                  <span className="min-w-0 flex-1">
                    <span className="block font-black text-navy">{thread ? t("sup.continue") : t("sup.ask")}</span>
                    <span className="mt-0.5 block truncate text-sm text-slate-500">{thread?.last_message ?? t("sup.replyTime")}</span>
                  </span>
                  {unread > 0 ? (
                    <span className="grid h-6 min-w-6 place-items-center rounded-full bg-brand-red px-1.5 text-xs font-bold text-white">{unread}</span>
                  ) : (
                    <Send className="h-5 w-5 shrink-0 text-brand" />
                  )}
                </button>
                {RESOURCES.length > 0 && (
                  <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
                    <p className="px-4 pb-2 pt-4 font-black text-navy">{t("sup.discover")}</p>
                    <form
                      className="mx-4 mb-2 flex overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-brand"
                      onSubmit={(e) => {
                        e.preventDefault();
                        (e.currentTarget.querySelector("input") as HTMLInputElement | null)?.blur();
                      }}
                    >
                      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("sup.searchArticles")} className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm outline-none" />
                      <button type="submit" aria-label={t("sup.searchArticles")} className="grid w-11 place-items-center bg-brand text-white">
                        <Search className="h-4 w-4" />
                      </button>
                    </form>
                    {search.trim() && <p className="px-4 pb-1 pt-1 text-xs font-bold text-slate-500">{found.length ? t("sup.results", { q: search.trim() }) : t("res.none")}</p>}
                    <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                      {(search.trim() ? found : RESOURCES.slice(0, 3)).map((r) => (
                        <li key={r.id}>
                          <button type="button" onClick={() => setReading(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50">
                            {r.cover && <img src={r.cover} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-xl object-cover" />}
                            <span className="min-w-0 flex-1">
                              <span className="line-clamp-2 block text-sm font-bold leading-snug text-navy">{resourceText(r.title, lang)}</span>
                              <span className="mt-0.5 line-clamp-1 block text-xs text-slate-500">{resourceText(r.description, lang)}</span>
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <Link to="/dashboard/resources" onClick={() => setOpen(false)} className="flex items-center gap-1.5 border-t border-slate-100 px-4 py-3 text-sm font-bold text-brand hover:underline">
                      <Library className="h-4 w-4" /> {t("sup.allResources")}
                    </Link>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3 bg-white px-3 py-3 shadow-sm">
                <button type="button" onClick={() => setView("home")} aria-label={t("sup.back")} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy">
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <Avatars size="h-8 w-8" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-black text-navy">{t("sup.team")}</span>
                  <span className="block truncate text-xs text-slate-500">{t("sup.replyTime")}</span>
                </span>
                <button type="button" onClick={() => setOpen(false)} aria-label={t("res.close")} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
                <Bubble mine={false} author="Outreach" photo={SUPPORT_TEAM[0].photo} body={t("sup.welcome", { name: first })} />
                {messages.map((m) => (
                  <Bubble key={m.id} mine={m.sender === "candidate"} author={m.sender === "admin" ? m.author_name ?? "Outreach" : null} photo={m.sender === "admin" ? teamPhoto(m.author_name) : null} body={m.body} time={chatTime(m.created_at, lang)} />
                ))}
              </div>
              <form onSubmit={send} className="border-t border-slate-200 bg-white p-3">
                {error && <p className="mb-2 text-xs font-bold text-brand-red">{error}</p>}
                <div className="flex items-end gap-2">
                  <textarea
                    rows={1}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    disabled={preview}
                    maxLength={4000}
                    placeholder={preview ? "Admin preview — reply from Admin → Support" : t("sup.placeholder")}
                    className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm outline-none focus:border-brand focus:bg-white"
                  />
                  <button type="submit" disabled={!draft.trim() || sending || preview} aria-label={t("sup.send")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-white transition hover:bg-brand/90 disabled:opacity-40">
                    <Send className="h-5 w-5" />
                  </button>
                </div>
              </form>
            </>
          )}
          <nav className="grid grid-cols-2 border-t border-slate-200 bg-white">
            {(
              [
                ["home", Home, t("sup.home")],
                ["messages", MessagesSquare, t("sup.messages")],
              ] as const
            ).map(([k, Icon, label]) => (
              <button key={k} type="button" onClick={() => setView(k)} className={`relative flex flex-col items-center gap-0.5 py-2.5 text-xs font-bold ${view === k ? "text-brand" : "text-slate-500 hover:text-navy"}`}>
                <span className="relative">
                  <Icon className="h-6 w-6" />
                  {k === "messages" && unread > 0 && (
                    <span className="absolute -right-2.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-brand-red px-1 text-[11px] font-bold text-white">{unread}</span>
                  )}
                </span>
                {label}
              </button>
            ))}
          </nav>
        </div>
      )}
      {reading && <ResourceViewer r={reading} onClose={() => setReading(null)} />}
    </>
  );
}

function Bubble({ mine, author, photo, body, time }: { mine: boolean; author: string | null; photo: string | null; body: string; time?: string }) {
  return (
    <div className={`flex items-end gap-2 ${mine ? "justify-end" : ""}`}>
      {!mine &&
        (photo ? (
          <img src={photo} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand/10 text-xs font-black text-brand">{(author ?? "O")[0]}</span>
        ))}
      <div className={`max-w-[80%] ${mine ? "items-end" : ""} flex flex-col`}>
        {!mine && author && <span className="mb-0.5 px-1 text-[11px] font-bold text-slate-500">{author}</span>}
        <div className={`whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed ${mine ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-white text-navy shadow-sm ring-1 ring-slate-200"}`}>{body}</div>
        {time && <span className={`mt-0.5 px-1 text-[10px] text-slate-400 ${mine ? "text-right" : ""}`}>{time}</span>}
      </div>
    </div>
  );
}
