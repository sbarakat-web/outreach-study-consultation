import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Toaster, toast } from "sonner";
import { ArrowLeft, ArrowRight, Check, Info, Loader2, NotebookPen, Play, Radio, ShieldCheck, Sparkles, X } from "lucide-react";
import { functionError, supabase } from "../../lib/supabase";
import { useAuth } from "../../lib/auth";
import { CHAPTERS, IMAGES, PROGRAMMES, findBestMatch, programmeValue } from "./data";
import { MaltaScene } from "./art";
import {
  DiscoverChapter,
  IntroChapter,
  OtherInfoChapter,
  PartnersChapter,
  ProgrammesChapter,
  ThankYouChapter,
  VisaChapter,
} from "./Chapters";
import { PresenterQueue, bucketize, queueOrder, type Candidate, type DocProgress } from "./PresenterQueue";
import { documentTypesFor } from "../../lib/options";
import { notifyCandidate } from "../admin/calls";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { CompleteDialog, type Outcome, type OutcomeEmail } from "./CompleteDialog";
import { buildPresentationPdf, pdfBase64, presentationFilename } from "./pdf";

const HIDDEN_ACTION = "hidden_from_presenter_queue";
const LOCAL_HIDDEN = "presenter_hidden_ids";

const isBooked = (c: Candidate) =>
  c.call_status === "confirmed" && !c.call_declined_at && !["interviewed", "no_longer_interested"].includes(c.session_outcome ?? "");

const OUTCOME_LABEL: Record<Outcome, string> = {
  interviewed: "Interviewed",
  no_attendance: "No show",
  no_longer_interested: "No Longer Interested",
  missed_call: "Missed call",
};

function readLocalHidden(): string[] {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_HIDDEN) ?? "[]");
  } catch {
    return [];
  }
}

export function OnlineSessions() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const reduce = useReducedMotion();
  const { session, isAdmin, isPresenter, loading } = useAuth();

  const programmeParam = params.get("programme");
  const personalLink = params.get("stage") === "interviewed" && !!programmeParam;
  const candidateParam = params.get("candidate");
  const presentRequested = params.get("present") === "1" || !!candidateParam;
  const staff = isAdmin || isPresenter;
  // Admins land in presenter mode on the plain page too (not on a student's personal link).
  const presenterMode = !personalLink && staff && (presentRequested || isAdmin);
  const liveParam = params.get("live");

  // ------------------------------------------------------------ presentation state
  const [open, setOpen] = useState(false);
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [chapter, setChapter] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(new Set([0]));
  const [area, setArea] = useState("english");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bestMatchId, setBestMatchId] = useState<string | undefined>();
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState("");
  const [notesOpen, setNotesOpen] = useState(false);
  const [liveCode, setLiveCode] = useState<string | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);

  // ------------------------------------------------------------ queue state
  const [queue, setQueue] = useState<Candidate[]>([]);
  const [hidden, setHidden] = useState<Set<string>>(new Set(readLocalHidden()));
  const [now, setNow] = useState(() => new Date());
  const [done, setDone] = useState(0);
  const [success, setSuccess] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [programmeFor, setProgrammeFor] = useState<Record<string, string>>({});
  const [docProgress, setDocProgress] = useState<Record<string, DocProgress>>({});

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const loadQueue = useCallback(async () => {
    const [list, log] = await Promise.all([
      supabase.from("consultations").select("*").eq("call_status", "confirmed").is("call_declined_at", null).order("preferred_call_at"),
      supabase.from("activity_log").select("consultation_id").eq("action", HIDDEN_ACTION),
    ]);
    if (list.error) toast.error(list.error.message);
    const booked = ((list.data as Candidate[]) ?? []).filter(isBooked);
    setQueue(booked);
    // Pre-call brief: required documents uploaded per candidate.
    if (booked.length) {
      const { data: docs } = await supabase
        .from("documents")
        .select("consultation_id, doc_type, review_status")
        .in(
          "consultation_id",
          booked.map((c) => c.id),
        );
      const progress: Record<string, DocProgress> = {};
      for (const c of booked) {
        const required = documentTypesFor(c.study_path).filter((t) => t.required);
        const have = new Set((docs ?? []).filter((d) => d.consultation_id === c.id && d.review_status !== "rejected").map((d) => d.doc_type));
        progress[c.id] = { done: required.filter((t) => have.has(t.key)).length, total: required.length };
      }
      setDocProgress(progress);
    }
    setHidden(new Set([...readLocalHidden(), ...(log.data ?? []).map((r) => r.consultation_id as string)]));
  }, []);

  useEffect(() => {
    if (presenterMode) loadQueue();
  }, [presenterMode, loadQueue]);

  useEffect(() => {
    if (!presenterMode) return;
    const channel = supabase
      .channel("presenter-candidate-updates")
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "consultations" }, ({ new: row }) => {
        const updated = row as Candidate;
        setQueue((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        setCandidate((current) => (current?.id === updated.id ? updated : current));
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [presenterMode]);

  const visibleQueue = useMemo(() => queue.filter((c) => !hidden.has(c.id)), [queue, hidden]);
  const ordered = useMemo(() => queueOrder(bucketize(visibleQueue, now)), [visibleQueue, now]);

  // ------------------------------------------------------------ opening a presentation
  const openPresentation = useCallback((c: Candidate | null, programmeHint?: string | null, programmeId?: string) => {
    const match = findBestMatch(programmeHint ?? c?.desired_course, c?.desired_course);
    const chosen = PROGRAMMES.find((p) => p.id === programmeId) ?? match;
    setCandidate(c);
    setBestMatchId(match?.id);
    setSelectedId(chosen?.id ?? null);
    setArea(chosen?.area ?? "english");
    setLiked(new Set());
    setNotesOpen(false);
    try {
      setNotes(c ? localStorage.getItem(`session_notes_${c.id}`) ?? "" : "");
    } catch {
      setNotes("");
    }
    setChapter(0);
    setVisited(new Set([0]));
    setUnavailable(null);
    setOpen(true);
  }, []);

  const startCandidate = (c: Candidate) => {
    setParams({ present: "1", candidate: c.id }, { replace: true });
    openPresentation(c, null, programmeFor[c.id]);
  };

  // Live notes: saved in this browser per candidate, prefilled into the session comment.
  const saveNotes = (text: string) => {
    setNotes(text);
    if (!candidate) return;
    try {
      localStorage.setItem(`session_notes_${candidate.id}`, text);
    } catch {
      // storage unavailable
    }
  };

  const toggleLike = (id: string) =>
    setLiked((l) => {
      const n = new Set(l);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  // ------------------------------------------------------------ live follow (Supabase Realtime broadcast)
  const broadcastState = useCallback(() => {
    channelRef.current?.send({ type: "broadcast", event: "state", payload: { chapter, area, selectedId } });
  }, [chapter, area, selectedId]);

  useEffect(() => {
    if (liveCode && !liveParam) broadcastState();
  }, [liveCode, liveParam, broadcastState]);

  const startLive = async () => {
    const code = liveCode ?? crypto.randomUUID().replace(/-/g, "").slice(0, 10);
    if (!liveCode) {
      const ch = supabase.channel(`live-${code}`, { config: { broadcast: { self: false } } });
      ch.on("broadcast", { event: "hello" }, () => broadcastState()).subscribe();
      channelRef.current = ch;
      setLiveCode(code);
    }
    const link = `${window.location.origin}/onlinesessions?live=${code}`;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Live link copied — send it to the student");
    } catch {
      toast.message(link);
    }
  };

  // Student following a live session.
  useEffect(() => {
    if (!liveParam) return;
    const ch = supabase.channel(`live-${liveParam}`, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "state" }, ({ payload }) => {
      setOpen(true);
      setChapter(payload.chapter);
      setVisited((v) => new Set(v).add(payload.chapter));
      setArea(payload.area);
      setSelectedId(payload.selectedId);
    }).subscribe((status) => {
      if (status === "SUBSCRIBED") ch.send({ type: "broadcast", event: "hello", payload: {} });
    });
    return () => {
      supabase.removeChannel(ch);
    };
  }, [liveParam]);

  useEffect(
    () => () => {
      if (channelRef.current) supabase.removeChannel(channelRef.current);
    },
    [],
  );

  // ?candidate=<id>: open that candidate straight away (must still be booked).
  useEffect(() => {
    if (!presenterMode || !candidateParam || open) return;
    let cancelled = false;
    supabase
      .from("consultations")
      .select("*")
      .eq("id", candidateParam)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        const c = data as Candidate | null;
        if (error || !c) setUnavailable("This candidate could not be found, or your account cannot read it.");
        else if (!isBooked(c)) setUnavailable(`${c.full_name} is not in the Booked Appointment stage anymore.`);
        else openPresentation(c);
      });
    return () => {
      cancelled = true;
    };
  }, [presenterMode, candidateParam]);

  const close = useCallback(() => {
    setOpen(false);
    if (candidateParam) setParams(presenterMode ? { present: "1" } : {}, { replace: true });
  }, [candidateParam, presenterMode, setParams]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !completeOpen && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, completeOpen, close]);

  const goTo = (i: number) => {
    setChapter(i);
    setVisited((v) => new Set(v).add(i));
  };

  // ------------------------------------------------------------ queue actions
  const hide = async (c: Candidate) => {
    setHidden((h) => new Set(h).add(c.id));
    const { error } = await supabase.from("activity_log").insert({ consultation_id: c.id, action: HIDDEN_ACTION });
    if (error) {
      // Not allowed to share it: remember in this browser only.
      try {
        localStorage.setItem(LOCAL_HIDDEN, JSON.stringify([...readLocalHidden(), c.id]));
      } catch {
        // storage unavailable
      }
      toast.message(`${c.full_name} hidden in this browser only`);
    } else toast.success(`${c.full_name} removed from the queue`);
  };

  const selectedProgramme = PROGRAMMES.find((p) => p.id === selectedId);

  const recordOutcome = (outcome: Outcome, comment: string, email?: OutcomeEmail) => {
    if (!candidate) return;
    const c = candidate;
    // Online sessions never open WhatsApp automatically; candidates are contacted by email.
    setBusy(true);
    (async () => {
      try {
        const { error } =
          outcome === "interviewed"
            ? await supabase.rpc("mark_candidate_interviewed", {
                _application_id: c.id,
                _comment: comment,
                _programme: selectedProgramme ? programmeValue(selectedProgramme) : null,
              })
            : await supabase.rpc("mark_candidate_session_outcome", { _application_id: c.id, _outcome: outcome, _comment: comment });
        if (error) {
          toast.error(
            error.message.includes("Booked Appointment")
              ? `${c.full_name} is no longer in the Booked Appointment stage.`
              : error.message.includes("INVALID_OUTCOME") || error.message.includes("session_outcome_check")
                ? "“Missed call” isn't switched on yet — run the missed-call SQL in Supabase first."
                : error.message,
          );
          return;
        }

        if (outcome === "interviewed" && selectedProgramme) {
          try {
            const doc = buildPresentationPdf(
              { name: c.full_name, email: c.email },
              selectedProgramme,
              PROGRAMMES.filter((p) => liked.has(p.id)),
            );
            const { data } = await supabase.functions.invoke("send-interview-recap", {
              body: {
                applicationId: c.id,
                programme: selectedProgramme.course,
                school: selectedProgramme.school,
                englishRequirement: selectedProgramme.english ?? "Confirm with school",
                presentationPdfBase64: pdfBase64(doc),
                presentationPdfFilename: presentationFilename(c.full_name),
              },
            });
            if (data?.ok) toast.success(`Email sent to ${c.full_name}`);
            else toast.error("Candidate was interviewed, but the recap email failed");
          } catch {
            toast.error("Candidate was interviewed, but the recap email failed");
          }
        } else if (outcome === "no_attendance") {
          // Automatic rebooking email: "pick a new time".
          const r = await notifyCandidate("rebook", c.id);
          toast.success(r.data?.ok ? `${c.full_name}: rebooking email sent` : `${c.full_name} moved to No show (rebooking email not sent)`);
        } else if (outcome === "missed_call") {
          // The apology the presenter previewed; older notify versions fall back to the standard "pick a new time" email.
          let r = await notifyCandidate("missed-call", c.id, undefined, { subject: email?.subject, message: email?.message });
          if (!r.data?.ok && ((await functionError(r.error, r.data)) ?? "").includes("Unknown type")) r = await notifyCandidate("rebook", c.id);
          if (r.data?.ok) toast.success(`Apology email sent to ${c.full_name} — they'll choose a new time on their dashboard`);
          else toast.error(`${c.full_name} moved to Missed call, but the email could not be sent`);
        } else {
          toast.success(`${c.full_name} moved to ${OUTCOME_LABEL[outcome]}`);
        }
        try {
          localStorage.removeItem(`session_notes_${c.id}`);
        } catch {
          // ignore
        }

        // Next candidate: the one after this in queue order.
        const idx = ordered.findIndex((x) => x.id === c.id);
        const next = ordered.filter((x) => x.id !== c.id)[Math.max(0, idx)] ?? null;
        setQueue((q) => q.filter((x) => x.id !== c.id));
        setDone((d) => d + 1);
        setSuccess(`${c.full_name} moved to ${OUTCOME_LABEL[outcome]}`);
        setCompleteOpen(false);
        setOpen(false);
        setParams({ present: "1" }, { replace: true });
        if (next) setTimeout(() => startCandidate(next), 1200);
      } finally {
        setBusy(false);
      }
    })();
  };

  // ------------------------------------------------------------ render
  const loginHref = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
  const checking = presentRequested && !personalLink && loading;
  const denied = presentRequested && !personalLink && !loading && !staff;
  const last = chapter === CHAPTERS.length - 1;
  const progress = Math.round(((chapter + 1) / CHAPTERS.length) * 100);

  return (
    <main className="relative h-[100svh] overflow-hidden bg-[#77c9f2]">
      <Toaster richColors position="top-center" />

      <Hero
        reduce={!!reduce}
        showButton={!presenterMode}
        label={liveParam ? "Follow my adviser live" : personalLink ? "View my programme" : "Start presentation"}
        onStart={() => openPresentation(null, personalLink ? programmeParam : null)}
      />

      {presenterMode && !open && (
        <PresenterQueue
          candidates={visibleQueue}
          now={now}
          done={done}
          success={success}
          currentId={candidate?.id ?? null}
          docs={docProgress}
          programmeFor={programmeFor}
          onProgramme={(id, pid) => setProgrammeFor((m) => ({ ...m, [id]: pid }))}
          onStart={startCandidate}
          onHide={hide}
        />
      )}

      {(checking || denied || unavailable) && (
        <div className="fixed inset-0 z-[55] grid place-items-center bg-[#031128]/90 p-6 text-center text-white backdrop-blur">
          <div className="max-w-md space-y-4">
            {checking ? (
              <>
                <Loader2 className="mx-auto h-10 w-10 animate-spin" />
                <h2 className="text-2xl font-black">Preparing the presentation</h2>
                <p className="text-white/75">Checking admin access and loading the selected candidate…</p>
              </>
            ) : denied ? (
              <>
                <ShieldCheck className="mx-auto h-12 w-12" />
                <h2 className="text-2xl font-black">Admin access required</h2>
                <p className="text-white/75">Sign in with an administrator or session-presenter account to open a candidate presentation.</p>
                <Link to={loginHref} className="inline-flex rounded-full bg-white px-6 py-3 font-extrabold text-[#092553] hover:bg-white/90">
                  Sign in and continue presentation
                </Link>
                {session && <p className="text-xs text-white/60">Signed in as {session.user.email} — this account has no presenter role.</p>}
              </>
            ) : (
              <>
                <Info className="mx-auto h-12 w-12" />
                <h2 className="text-2xl font-black">Presentation unavailable</h2>
                <p className="text-white/75">{unavailable}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {isAdmin && (
                    <button
                      onClick={() => navigate("/admin?view=booked")}
                      className="rounded-full bg-white px-5 py-2.5 font-extrabold text-[#092553] hover:bg-white/90"
                    >
                      Back to Booked Appointments
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setUnavailable(null);
                      setParams({ present: "1" }, { replace: true });
                    }}
                    className="rounded-full px-5 py-2.5 font-extrabold text-white ring-2 ring-white/60 hover:bg-white/10"
                  >
                    Open presenter queue
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <AnimatePresence>
        {open && (
          <motion.div
            key="presentation"
            className="fixed inset-0 z-50 flex items-stretch justify-center bg-white"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0.1 : 0.2 }}
          >
            <motion.section
              role="dialog"
              aria-modal="true"
              aria-labelledby="chapter-title"
              className="relative flex h-full w-full max-w-none flex-col overflow-hidden bg-sky-50/40"
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 45, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={reduce ? { duration: 0.1 } : { type: "spring", stiffness: 360, damping: 30 }}
            >
              <div aria-hidden className="h-2 shrink-0 bg-gradient-to-r from-[#d91c2b] via-[#8f2be8] to-[#078bc7]" />
              <div className="flex shrink-0 items-start justify-between gap-2 px-3 pt-2 sm:items-center sm:px-8 sm:pt-3">
                {presenterMode ? (
                  <div className="mobile-scroll flex max-w-[calc(100vw-4rem)] items-center gap-1.5 overflow-x-auto pb-1 sm:max-w-none sm:flex-wrap sm:overflow-visible sm:pb-0">
                    {isAdmin && (
                      <Link to="/admin?view=booked" className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200">
                        <ArrowLeft className="h-3.5 w-3.5" /> Booked Appointments
                      </Link>
                    )}
                    {candidate && (
                      <button
                        onClick={() => setNotesOpen((o) => !o)}
                        aria-pressed={notesOpen}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${notesOpen ? "bg-[#5424c7] text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                      >
                        <NotebookPen className="h-3.5 w-3.5" /> Notes{notes ? " ·" : ""}
                      </button>
                    )}
                    <button
                      onClick={startLive}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${liveCode ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
                    >
                      <Radio className="h-3.5 w-3.5" /> {liveCode ? "Live · copy link" : "Share live link"}
                    </button>
                  </div>
                ) : liveParam ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700">
                    <Radio className="h-3.5 w-3.5" /> Following your adviser live
                  </span>
                ) : (
                  <span />
                )}
                <button
                  onClick={close}
                  aria-label="Close presentation"
                  className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-600 outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-[#5424c7]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-8 sm:px-8 sm:pb-10">
                <div className="mx-auto w-full max-w-[920px]">
                <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.2em] text-[#078bc7]">
                  <Sparkles className="h-3.5 w-3.5" /> Your Malta journey
                </p>
                {presenterMode && candidate && (
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900 ring-1 ring-emerald-200">
                    <span>
                      <strong>Full name:</strong> {candidate.full_name}
                    </span>
                    <span>
                      <strong>Email:</strong> {candidate.email}
                    </span>
                    <span>
                      <strong>Programme chosen:</strong> {selectedProgramme?.course ?? (candidate.desired_course || "Not selected")}
                    </span>
                  </div>
                )}
                <h1 id="chapter-title" className="mt-3 text-3xl font-black leading-tight text-[#092553] sm:text-4xl lg:text-5xl">
                  {CHAPTERS[chapter].title}
                </h1>
                <p className="mt-2 text-base leading-7 text-slate-600">{CHAPTERS[chapter].subtitle}</p>

                <div role="tablist" aria-label="Chapters" className="mobile-scroll mt-4 flex snap-x gap-1 overflow-x-auto rounded-2xl bg-slate-100 p-1.5 sm:mt-5">
                  {CHAPTERS.map((c, i) => {
                    const active = i === chapter;
                    const finished = visited.has(i) && i < chapter;
                    return (
                      <button
                        key={c.title}
                        role="tab"
                        aria-selected={active}
                        onClick={() => goTo(i)}
                        className={`shrink-0 snap-start rounded-xl px-4 py-2 text-sm font-bold transition outline-none focus-visible:ring-2 focus-visible:ring-[#5424c7] ${
                          active ? "bg-white text-[#5424c7] shadow" : finished ? "text-emerald-600 hover:bg-white/60" : "text-slate-600 hover:bg-white/60"
                        }`}
                      >
                        {finished && "✓ "}
                        {c.title}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-6">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={chapter}
                      initial={reduce ? { opacity: 0 } : { opacity: 0, x: 18 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, x: -18 }}
                      transition={{ duration: reduce ? 0.1 : 0.25 }}
                    >
                      {chapter === 0 && <IntroChapter welcomeName={presenterMode ? candidate?.full_name : undefined} />}
                      {chapter === 1 && <DiscoverChapter />}
                      {chapter === 2 && (
                        <ProgrammesChapter
                          area={area}
                          setArea={setArea}
                          selectedId={selectedId}
                          setSelectedId={setSelectedId}
                          bestMatchId={bestMatchId}
                          liked={liked}
                          onToggleLike={toggleLike}
                        />
                      )}
                      {chapter === 3 && <VisaChapter />}
                      {chapter === 4 && <PartnersChapter />}
                      {chapter === 5 && <OtherInfoChapter />}
                      {chapter === 6 && <ThankYouChapter celebrate={CHAPTERS.every((_, index) => visited.has(index))} />}
                    </motion.div>
                  </AnimatePresence>
                </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-between gap-1.5 border-t border-slate-200 bg-slate-50 px-2 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:gap-2 sm:px-8 sm:py-3">
                <button
                  onClick={() => (chapter === 0 ? close() : goTo(chapter - 1))}
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold text-slate-600 outline-none hover:bg-slate-200 focus-visible:ring-2 focus-visible:ring-[#5424c7]"
                >
                  <ArrowLeft className="h-4 w-4" /> {chapter === 0 ? "Back to Malta" : "Previous"}
                </button>
                <p className="hidden text-[10px] font-black uppercase tracking-[0.18em] text-slate-400 sm:block">Session progress {progress}%</p>
                <div className="flex gap-2">
                  {presenterMode && candidate && last && (
                    <button
                      onClick={() => setCompleteOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white outline-none hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2"
                    >
                      <Check className="h-4 w-4" /> Complete session
                    </button>
                  )}
                  {!last && (
                    <button
                      onClick={() => goTo(chapter + 1)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#092553] px-5 py-2.5 text-sm font-extrabold text-white outline-none hover:bg-[#153d77] focus-visible:ring-2 focus-visible:ring-[#5424c7] focus-visible:ring-offset-2"
                    >
                      Next <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              {notesOpen && (
                <aside className="absolute bottom-[68px] right-0 top-12 z-10 flex w-full max-w-sm flex-col border-l border-slate-200 bg-white p-4 shadow-2xl sm:rounded-bl-2xl">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-sm font-black text-[#092553]">
                      <NotebookPen className="h-4 w-4" /> Session notes
                    </p>
                    <button aria-label="Close notes" onClick={() => setNotesOpen(false)} className="rounded-full p-1 text-slate-400 hover:bg-slate-100">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {candidate?.candidate_questions && (
                    <div className="mb-3 rounded-xl border border-violet-200 bg-violet-50 p-3">
                      <p className="text-[10px] font-black uppercase tracking-wider text-[#5424c7]">Candidate questions</p>
                      <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{candidate.candidate_questions}</p>
                    </div>
                  )}
                  <textarea
                    className="field min-h-0 flex-1 resize-none"
                    placeholder="Questions, decisions, documents to request… Saved automatically and added to the session comment."
                    value={notes}
                    onChange={(e) => saveNotes(e.target.value)}
                    autoFocus
                  />
                  <p className="mt-2 text-[11px] text-slate-400">Saved in this browser · prefilled when you complete the session.</p>
                </aside>
              )}
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>

      {candidate && (
        <CompleteDialog
          key={candidate.id}
          open={completeOpen}
          onOpenChange={setCompleteOpen}
          name={candidate.full_name}
          hasProgramme={!!selectedProgramme}
          initialComment={notes}
          busy={busy}
          onOutcome={recordOutcome}
        />
      )}
    </main>
  );
}

function Hero({ reduce, showButton, label, onStart }: { reduce: boolean; showButton: boolean; label: string; onStart: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <motion.div
        className="absolute inset-0"
        initial={{ opacity: 0, scale: reduce ? 1 : 1.035 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: reduce ? 0.2 : 1.2, ease: "easeOut" }}
      >
        {failed ? (
          <MaltaScene className="h-full w-full" />
        ) : (
          <picture>
            <source media="(max-width: 639px)" srcSet={IMAGES.heroMobile} />
            <img src={IMAGES.heroDesktop} alt="Study in Malta" className="h-full w-full object-cover object-center" onError={() => setFailed(true)} />
          </picture>
        )}
      </motion.div>
      {failed && (
        <div className="pointer-events-none absolute left-[8vw] top-[12svh] max-w-xl pr-6">
          <img src="/logo.png" alt="" className="mb-4 w-52 rounded-xl bg-white/90 p-2.5 shadow" />
          <h1 className="text-4xl font-black leading-tight text-[#092553] drop-shadow-sm sm:text-6xl">Your Malta study session</h1>
          <p className="mt-3 text-lg font-semibold text-[#092553]/80">Programmes, visa steps and life in Malta — explained in one guided session.</p>
        </div>
      )}
      {showButton && (
        <motion.button
          onClick={onStart}
          initial={{ opacity: 0, y: reduce ? 0 : 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55, duration: reduce ? 0.1 : 0.5 }}
          className="group absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 inline-flex -translate-x-1/2 items-center gap-3 whitespace-nowrap rounded-full border-2 border-white bg-[#092553] px-7 py-4 text-lg font-extrabold text-white shadow-[0_16px_40px_rgba(3,17,40,0.4)] outline-none transition-colors hover:bg-[#153d77] focus-visible:ring-4 focus-visible:ring-white/60 sm:bottom-10 sm:left-[8vw] sm:translate-x-0"
        >
          <Play className="h-5 w-5 fill-current" /> {label}
          <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
        </motion.button>
      )}
    </>
  );
}
