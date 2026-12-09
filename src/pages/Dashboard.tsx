import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { AlertCircle, BookOpen, CalendarCheck, Camera, CheckCircle2, Circle, Clock, Copy, FileText, Gift, GraduationCap, Library, MessageCircle, School, Settings, Sparkles, Star, Trash2, Upload, UserRound } from "lucide-react";
import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { ENGLISH_LEVELS, PROGRAMMES as STUDY_AREAS, STATUSES, STUDY_PATHS, callStage, documentTypesFor, formatSlot, labelFor, statusLabel, waLink, whatsappNumber, type DocumentType } from "../lib/options";
import { useI18n } from "../lib/i18n";
import type { Consultation, DocumentRow } from "../lib/types";
import { Alert, Button, Card, Spinner, StatusBadge } from "../components/ui";
import { BookingCalendar } from "../components/BookingCalendar";
import { CountryPicker } from "../components/CountryPicker";
import { COUNTRIES, detectCountry } from "../lib/countries";
import type { TabItem } from "../components/TabBar";
import { AppShell, Fab, StatStrip } from "../components/dash";
import { AccountSettings } from "./Settings";
import { RESOURCES } from "./Resources";
import { OnlineEnrolmentForm } from "./OnlineEnrolment";

// Switched on once the book-call function that receives enrolments is deployed.
const ONLINE_ENROLMENT_LIVE = false;
import { AREAS, ENGLISH_PROVIDERS, LEVEL_STYLE, ONLINE_ENGLISH, ONLINE_ENGLISH_COURSE, PROGRAMMES, SCHOLARSHIPS, findBestMatch } from "./sessions/data";

// Candidate-facing milestones (a subset of the CRM stages).
const MILESTONES = ["new", "consultation_booked", "interviewed"];

interface CandidateContext {
  c: Consultation;
  docs: DocumentRow[];
  reload: () => void;
  userId: string;
}

const useCandidate = () => useOutletContext<CandidateContext>();

// A required document counts once it has a file that wasn't rejected.
export const requiredProgress = (c: Consultation, docs: DocumentRow[]) => {
  const required = documentTypesFor(c.study_path).filter((t) => t.required);
  const done = required.filter((t) => docs.some((d) => d.doc_type === t.key && d.review_status !== "rejected")).length;
  return { done, total: required.length };
};

/** Candidate area: one application, with a sidebar for the call, documents and invites. */
export function CandidateLayout() {
  const { session, signOut, isAdmin } = useAuth();
  const [searchParams] = useSearchParams();
  const previewId = isAdmin ? searchParams.get("preview") : null;
  const navigate = useNavigate();
  const { t } = useI18n();
  const userId = session!.user.id;
  const [c, setC] = useState<Consultation | null | undefined>(undefined);
  const [docs, setDocs] = useState<DocumentRow[]>([]);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    const consultationQuery = supabase.from("consultations").select("*");
    const res = previewId
      ? await consultationQuery.eq("id", previewId).maybeSingle()
      : await consultationQuery
          .or(`user_id.eq.${userId},email.eq."${(session!.user.email ?? "").toLowerCase()}"`)
          .order("created_at", { ascending: false })
          .limit(20);
    const d = previewId
      ? await supabase.from("documents").select("*").eq("consultation_id", previewId).order("created_at")
      : await supabase.from("documents").select("*").eq("user_id", userId).order("created_at");
    if (res.error) setError(res.error.message);
    const candidate = previewId
      ? (res.data as Consultation | null)
      : ((res.data as Consultation[] | null) ?? []).find((row) => row.tracking?.source !== "school_visa_process") ?? null;
    setC(candidate);
    setDocs(d.data ?? []);
  }, [userId, session, previewId]);

  useEffect(() => {
    reload();
  }, [reload]);

  if (c === undefined) return <Spinner />;

  if (c === null) {
    return (
      <div className="mx-auto max-w-xl pt-6">
        {error && <Alert>{error}</Alert>}
        <Card>
          <div className="px-6 py-10 text-center">
            <p className="text-slate-600">{t("dash.noApp")}</p>
            <Link to="/" className="mt-4 inline-block">
              <Button>{t("dash.start")}</Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const myDocs = docs.filter((d) => d.consultation_id === c.id);
  const progress = requiredProgress(c, myDocs);
  const rejected = myDocs.filter((d) => d.review_status === "rejected").length;
  const docBadge = (
    <span
      className={`rounded-full px-1.5 text-[11px] ${
        rejected ? "bg-brand-red/15 text-brand-red" : progress.done === progress.total ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
      }`}
    >
      {rejected ? `!${rejected}` : `${progress.done}/${progress.total}`}
    </span>
  );
  const previewSuffix = previewId ? `?preview=${encodeURIComponent(previewId)}` : "";
  const tabs: TabItem[] = [
    { to: `/dashboard${previewSuffix}`, label: t("side.call"), icon: CalendarCheck, end: true },
    { to: `/dashboard/programme${previewSuffix}`, label: t("side.programme"), icon: GraduationCap },
    { to: `/dashboard/documents${previewSuffix}`, label: t("side.documents"), icon: FileText, badge: progress.done < progress.total || rejected ? docBadge : undefined },
    { to: `/dashboard/resources${previewSuffix}`, label: t("side.resources"), icon: Library, badge: RESOURCES.length ? <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-red px-1.5 text-[11px] font-black leading-none text-white">{RESOURCES.length}</span> : undefined },
    { to: `/dashboard/invite${previewSuffix}`, label: t("side.invite"), icon: Gift },
    { to: `/dashboard/settings${previewSuffix}`, label: t("side.settings"), icon: Settings },
  ];

  const first = c.full_name.split(" ")[0];
  return (
    <AppShell
      name={c.full_name}
      welcome={t("side.welcome", { name: first })}
      role={t("side.role")}
      items={tabs.map((tab) => (tab.to === "/dashboard/documents" ? { ...tab, badge: docBadge } : tab))}
      mobileItems={tabs}
      label={t("side.label")}
      signOutLabel={t("nav.signOut")}
      onSignOut={async () => {
        await signOut();
        navigate("/");
      }}
      fab={whatsappNumber ? <Fab href={waLink(whatsappNumber)} label={t("side.help")} icon={MessageCircle} className="bg-[#25D366]" /> : undefined}
    >
      <div className="max-w-4xl space-y-6">
        {previewId && (
          <Alert tone="success">
            Admin preview · You are viewing {c.full_name}'s candidate dashboard. <Link to={`/admin?lead=${encodeURIComponent(c.id)}`} className="font-bold underline">Return to admin</Link>
          </Alert>
        )}
        {error && <Alert>{error}</Alert>}
        <Outlet context={{ c, docs: myDocs, reload, userId } satisfies CandidateContext} />
      </div>
    </AppShell>
  );
}

export function SettingsPage() {
  const { c, reload } = useCandidate();
  return <AccountSettings c={c} onSaved={reload} />;
}

export function ProgrammePage() {
  const { c, reload } = useCandidate();
  const [questions, setQuestions] = useState(c.candidate_questions ?? "");
  const [savingQuestions, setSavingQuestions] = useState(false);
  const [questionStatus, setQuestionStatus] = useState<"" | "saved" | "error">("");
  const selectedName = c.desired_course?.trim() || labelFor(STUDY_PATHS, c.study_path);
  const isOnlineEnglish = selectedName === ONLINE_ENGLISH_COURSE;
  const isEnglishCourse = !isOnlineEnglish && (c.study_path === "english" || selectedName.toLowerCase().includes("english"));
  const selectedEnglishCourse = isEnglishCourse
    ? ENGLISH_PROVIDERS.flatMap((provider) =>
        provider.rows.map((row) => ({ provider, row, value: `${row[0]} — ${row[1]} — ${row[2]} · ${provider.name}` })),
      ).find((course) => course.value === selectedName)
    : undefined;
  const isStudyArea = STUDY_AREAS.some((area) => area.toLowerCase() === selectedName.toLowerCase());
  const normaliseArea = (value: string) => value.toLowerCase().replaceAll("&", "and").replace(/[^a-z0-9]+/g, " ").trim();
  const selectedArea = isStudyArea ? AREAS.find((area) => normaliseArea(area.name) === normaliseArea(selectedName)) : undefined;
  const availableProgrammes = selectedArea ? PROGRAMMES.filter((item) => item.area === selectedArea.key) : [];
  const programme = isStudyArea || isEnglishCourse
    ? undefined
    : findBestMatch(selectedName);

  const details = programme
    ? [
        ["Institution", programme.school, School],
        ["Study level", LEVEL_STYLE[programme.level].label.replace(" programmes", ""), GraduationCap],
        ["Qualification", [programme.qualification, programme.credits].filter(Boolean).join(" · "), GraduationCap],
        ["Duration", programme.duration, Clock],
        ["Total tuition fee", programme.totalFee ?? "Confirm with school", Star],
        ["English requirement", programme.english ?? "Confirm with school", BookOpen],
        ["Entry requirement", programme.requirement ?? "School assessment", CheckCircle2],
      ] as const
    : [];
  const scholarships = programme ? SCHOLARSHIPS[programme.area]?.[programme.level] ?? [] : [];

  const saveQuestions = async (event: FormEvent) => {
    event.preventDefault();
    setSavingQuestions(true);
    setQuestionStatus("");
    const { error } = await supabase.rpc("save_candidate_questions", {
      p_consultation_id: c.id,
      p_questions: questions,
    });
    setSavingQuestions(false);
    if (error) return setQuestionStatus("error");
    setQuestionStatus("saved");
    reload();
  };

  return (
    <div className="space-y-6">
      <Card>
        <div className="overflow-hidden">
          <div className="bg-gradient-to-br from-[#092553] via-[#352081] to-[#5424c7] px-5 py-7 text-white sm:px-7">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-white/65">Your selected programme</p>
            <h1 className="mt-2 text-2xl font-black sm:text-3xl">{programme?.course ?? selectedName}</h1>
            <p className="mt-1 text-sm text-white/75">
              {programme ? programme.school : "Your adviser will help you select the best programme within this study area."}
            </p>
          </div>

          <div className="space-y-6 px-5 py-6 sm:px-7">
            {programme ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {details.map(([label, value, Icon]) => (
                    <div key={label} className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                      <Icon className="h-5 w-5 text-brand" />
                      <p className="mt-3 text-[11px] font-black uppercase tracking-wider text-slate-400">{label}</p>
                      <p className="mt-1 font-bold text-navy">{value}</p>
                    </div>
                  ))}
                </div>

                <div>
                  <h2 className="font-black text-navy">Tuition fee schedule</h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    {programme.fees.map((fee, index) => (
                      <div key={`${fee}-${index}`} className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 text-sm">
                        <span className="text-slate-500">Year {index + 1}</span>
                        <strong className="text-navy">{fee === "-" ? "Included / not applicable" : fee}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                {scholarships.length > 0 && (
                  <div className="rounded-2xl bg-emerald-50 p-5 ring-1 ring-emerald-200">
                    <h2 className="font-black text-emerald-900">Scholarship guidance</h2>
                    <ul className="mt-2 space-y-2 text-sm leading-relaxed text-emerald-900/80">
                      {scholarships.map((scholarship) => (
                        <li key={scholarship} className="flex gap-2">
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {scholarship}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
                  Fees, scholarships, admission requirements, intake dates and availability are guidance from the Online Sessions programme information. Your adviser and the institution will confirm the final details before enrolment.
                </p>
              </>
            ) : (
              <>
                <div className="rounded-2xl bg-violet-50 p-5 ring-1 ring-violet-100">
                  <Sparkles className="h-7 w-7 text-brand" />
                  <h2 className="mt-3 text-lg font-black text-navy">Let us find the right programme for you</h2>
                  <p className="mt-1 text-sm leading-relaxed text-slate-600">
                    You selected {selectedName}. Review the attached programme details below, then book a free guidance call so we can confirm the best level, institution and option for your profile.
                  </p>
                </div>

                {selectedEnglishCourse && (
                  <section className="rounded-2xl border-2 border-violet-200 bg-white p-5 shadow-sm">
                    <p className="text-xs font-black uppercase tracking-wider text-brand">Your selected English course</p>
                    <h2 className="mt-1 text-xl font-black text-navy">{selectedEnglishCourse.row[0]} — {selectedEnglishCourse.row[1]}</h2>
                    <p className="mt-1 text-sm font-semibold text-slate-500">{selectedEnglishCourse.provider.name}</p>
                    <dl className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {selectedEnglishCourse.provider.columns.map((column, index) => (
                        <div key={column} className="rounded-xl bg-slate-50 p-3">
                          <dt className="text-[10px] font-black uppercase tracking-wider text-slate-400">{column}</dt>
                          <dd className="mt-1 font-bold text-slate-700">{selectedEnglishCourse.row[index] ?? "—"}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}

                {availableProgrammes.length > 0 && (
                  <section>
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <p className="text-xs font-black uppercase tracking-wider text-brand">Programme details</p>
                        <h2 className="mt-1 text-xl font-black text-navy">Available {selectedArea?.name} options</h2>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">{availableProgrammes.length} programmes</span>
                    </div>
                    <div className="mt-4 grid gap-4 lg:grid-cols-2">
                      {availableProgrammes.map((option) => {
                        const optionScholarships = SCHOLARSHIPS[option.area]?.[option.level] ?? [];
                        return (
                          <article key={option.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                            <div className="border-b border-slate-100 p-5">
                              <span className={`text-xs font-black uppercase tracking-wider ${LEVEL_STYLE[option.level].text}`}>
                                {LEVEL_STYLE[option.level].label.replace(" programmes", "")}
                              </span>
                              <h3 className="mt-2 text-lg font-black leading-tight text-navy">{option.course}</h3>
                              <p className="mt-1 text-sm font-semibold text-slate-500">{option.school}</p>
                            </div>
                            <dl className="grid grid-cols-1 gap-px bg-slate-200 text-sm min-[420px]:grid-cols-2">
                              {[
                                ["Qualification", [option.qualification, option.credits].filter(Boolean).join(" · ")],
                                ["Duration", option.duration],
                                ["Total fee", option.totalFee ?? "Confirm with school"],
                                ["English", option.english ?? "Confirm with school"],
                                ["Entry requirement", option.requirement ?? "School assessment"],
                                ["Yearly fees", option.fees.filter((fee) => fee !== "-").join(" · ")],
                              ].map(([label, value]) => (
                                <div key={label} className="bg-slate-50 p-3">
                                  <dt className="text-[10px] font-black uppercase tracking-wider text-slate-400">{label}</dt>
                                  <dd className="mt-1 font-bold text-slate-700">{value}</dd>
                                </div>
                              ))}
                            </dl>
                            {optionScholarships.length > 0 && (
                              <div className="bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
                                Scholarship guidance available — ask your adviser to confirm your eligibility.
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                    <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
                      These programme details use the same information shown during Online Sessions. Fees, scholarships, admission requirements, intake dates and availability must be reconfirmed before enrolment.
                    </p>
                  </section>
                )}

                {isOnlineEnglish && (
                  <>
                    <OnlineEnglishProgrammes />
                    {ONLINE_ENROLMENT_LIVE && <OnlineEnrolmentForm c={c} onSaved={reload} />}
                  </>
                )}

                {isEnglishCourse && (
                  <section>
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <p className="text-xs font-black uppercase tracking-wider text-brand">Course details and prices</p>
                        <h2 className="mt-1 text-xl font-black text-navy">Available English courses</h2>
                      </div>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-500">{ENGLISH_PROVIDERS.length} providers</span>
                    </div>
                    <div className="mt-4 space-y-5">
                      {ENGLISH_PROVIDERS.map((provider) => (
                        <article key={provider.name} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 p-5">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-wider text-brand">{provider.eyebrow}</p>
                              <h3 className="mt-1 text-lg font-black text-navy">{provider.name}</h3>
                            </div>
                            <span className="rounded-full bg-violet-100 px-3 py-1 text-xs font-bold text-brand">{provider.pill}</span>
                          </div>
                          <div className="mobile-scroll overflow-x-auto" role="region" aria-label={`${provider.name} course prices`} tabIndex={0}>
                            <table className="w-full min-w-[720px] text-left text-xs">
                              <thead className="bg-[#092553] text-white">
                                <tr>
                                  {provider.columns.map((column) => (
                                    <th key={column} className="whitespace-nowrap px-3 py-2.5 font-bold">{column}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {provider.rows.map((row, rowIndex) => (
                                  <tr
                                    key={`${provider.name}-${rowIndex}`}
                                    className={`${`${row[0]} — ${row[1]} — ${row[2]} · ${provider.name}` === selectedName ? "bg-violet-100 ring-1 ring-inset ring-violet-300" : rowIndex % 2 ? "bg-slate-50" : "bg-white"}`}
                                  >
                                    {row.map((cell, cellIndex) => (
                                      <td key={`${cell}-${cellIndex}`} className={`whitespace-nowrap px-3 py-2.5 ${cellIndex < 2 ? "font-bold text-slate-800" : "text-slate-600"}`}>
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {(provider.notes.length > 0 || provider.offer) && (
                            <div className="space-y-2 border-t border-slate-100 p-4">
                              {provider.notes.map((note) => (
                                <p key={note.text} className={`rounded-xl px-3 py-2 text-xs ${note.tone === "amber" ? "bg-amber-50 text-amber-900" : "bg-sky-50 text-sky-900"}`}>
                                  {note.text}
                                </p>
                              ))}
                              {provider.offer && (
                                <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200">
                                  <p className="text-[10px] font-black uppercase tracking-wider">Special offer</p>
                                  <p className="mt-1 font-black">{provider.offer.title} — <s className="font-semibold opacity-60">{provider.offer.was}</s> {provider.offer.now}</p>
                                  <p>{provider.offer.detail}</p>
                                  <p>{provider.offer.admission}</p>
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                    <p className="mt-4 rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
                      English-course prices, schedules and availability use the same information shown in Online Sessions and must be reconfirmed before enrolment.
                    </p>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <form onSubmit={saveQuestions} className="space-y-4 px-5 py-6 sm:px-7">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-violet-100 text-brand">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-black text-navy">Questions for your consultation</h2>
              <p className="text-sm text-slate-500">Save your questions before the call. Your interviewer will see them in Online Sessions and can prepare clear answers.</p>
            </div>
          </div>
          <textarea
            className="field min-h-32 resize-y"
            maxLength={1500}
            placeholder="For example: Am I eligible for this programme? Can I pay tuition in instalments? Which intake is available?"
            value={questions}
            onChange={(event) => {
              setQuestions(event.target.value);
              setQuestionStatus("");
            }}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-400">{questions.length}/1500 characters</span>
            <div className="flex items-center gap-3">
              {questionStatus === "saved" && <span className="text-sm font-bold text-emerald-700">Questions saved</span>}
              {questionStatus === "error" && <span className="text-sm font-bold text-red-600">Could not save. Please try again.</span>}
              <Button type="submit" loading={savingQuestions} disabled={questions.trim() === (c.candidate_questions ?? "").trim()}>
                Save questions
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Book the free call right here: questions about the programme are answered in the call. */}
      {c.status !== "not_interested" && c.session_outcome !== "interviewed" && (
        <Card>
          <div className="space-y-4 px-5 py-6 sm:px-7">
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <MessageCircle className="h-5 w-5 shrink-0 text-brand" />
              Want more information about this programme, fees or the next steps? Book your free call and we'll answer all your questions.
            </p>
            <BookingCalendar c={c} onRequested={reload} />
          </div>
        </Card>
      )}
    </div>
  );
}

export function CallPage() {
  const { c, docs, reload } = useCandidate();
  const { t, tv } = useI18n();
  const justApplied = (useLocation().state as { justApplied?: boolean } | null)?.justApplied;
  // A no-show is back at the start until a new call is booked.
  const reached = c.status === "no_show" ? 0 : MILESTONES.indexOf(c.status);
  const lost = c.status === "not_interested";
  const progress = requiredProgress(c, docs);
  const rejected = docs.filter((d) => d.review_status === "rejected").length;

  const stage = callStage(c);
  const cancelledAppointment = !!c.tracking?.appointment_cancelled_at && c.call_status === "none";
  const callAt = stage === "confirmed" ? c.preferred_call_at : stage === "suggested" ? c.suggested_call_at : c.requested_call_times[0];

  return (
    <>
      <StatStrip
        items={[
          {
            icon: CalendarCheck,
            label: t("stat.call"),
            value: callAt ? formatSlot(callAt, { weekday: undefined, hour: undefined, minute: undefined }) : "—",
            sub: callAt
              ? `${formatSlot(callAt, { weekday: undefined, day: undefined, month: undefined })} · ${stage === "confirmed" ? t("tl.confirmed") : stage === "suggested" ? t("stat.waiting") : t("stat.requested")}`
              : t("stat.notBooked"),
            tone: stage === "confirmed" ? "text-emerald-600" : stage === "suggested" ? "text-brand" : undefined,
          },
          { icon: FileText, label: t("stat.docs"), value: `${progress.done}/${progress.total}`, sub: t("stat.uploaded"), tone: progress.done === progress.total ? "text-emerald-600" : undefined },
          { icon: Star, label: t("stat.status"), value: <span className="text-lg sm:text-xl">{c.status === "new" ? t("status.received") : tv(statusLabel(c.status))}</span> },
        ]}
      />
      {!lost && (!c.country || !c.whatsapp) && <CompleteProfile c={c} onSaved={reload} />}
      {justApplied && (
        <Alert tone="success">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" /> {t("dash.justApplied")}
          </span>
        </Alert>
      )}

      <Card>
        <div className="space-y-5 px-5 py-6 sm:px-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("dash.myApplication")}</p>
              <h1 className="mt-1 text-xl font-black sm:text-2xl">{tv(c.desired_course || labelFor(STUDY_PATHS, c.study_path))}</h1>
              <p className="text-sm text-slate-500">{t("dash.englishLevel", { level: tv(labelFor(ENGLISH_LEVELS, c.english_level)) })}</p>
            </div>
            <StatusBadge label={c.status === "new" ? t("status.received") : tv(statusLabel(c.status))} muted={lost} />
          </div>

          {!lost && c.session_outcome === "interviewed" ? (
            <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-emerald-50 px-4 py-4 ring-1 ring-emerald-200 sm:px-5">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
                <div>
                  <p className="font-black">{t("sess.doneTitle")}</p>
                  <p className="text-sm text-slate-600">{t("sess.doneText")}</p>
                  {c.documents_due_at && progress.done < progress.total && (
                    <p className="mt-1 text-sm font-bold text-amber-800">
                      {t("docs.dueBy", { date: formatSlot(c.documents_due_at, { hour: undefined, minute: undefined, weekday: "long", month: "long" }) })}
                    </p>
                  )}
                </div>
              </div>
              <Link to="/dashboard/documents">
                <Button>{t("dash.uploadDocs")}</Button>
              </Link>
            </div>
          ) : (
            !lost && (
              <>
                {c.session_outcome === "no_attendance" && c.call_status !== "confirmed" && <Alert tone="info">{t("sess.missed")}</Alert>}
                {c.session_outcome === "missed_call" && c.call_status === "none" && <Alert tone="info">{t("sess.missedByUs")}</Alert>}
                <BookingCalendar c={c} onRequested={reload} />
              </>
            )
          )}

          {lost && <BookAgain c={c} onRequested={reload} />}

          {!lost && (progress.done < progress.total || rejected > 0) && (
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 ${rejected ? "bg-brand-red/5" : "bg-brand/5"}`}
            >
              <p className="flex items-center gap-2 text-sm">
                {rejected ? <AlertCircle className="h-4 w-4 text-brand-red" /> : <FileText className="h-4 w-4 text-brand" />}
                <span>
                  {rejected ? t("dash.docsRejected", { n: rejected }) : t("dash.docsNudge", { done: progress.done, total: progress.total })}
                </span>
              </p>
              <Link to="/dashboard/documents">
                <Button variant="secondary">{t("dash.uploadDocs")}</Button>
              </Link>
            </div>
          )}

          {!lost && (
            <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label={t("dash.progress")}>
              {MILESTONES.map((m, i) => (
                <li key={m} className="space-y-1">
                  <span className={`block h-1.5 rounded-full ${cancelledAppointment && m === "consultation_booked" ? "bg-brand-red" : i <= reached ? "bg-brand" : "bg-slate-200"}`} />
                  <span className={`block text-[10px] font-medium leading-tight ${cancelledAppointment && m === "consultation_booked" ? "font-bold text-brand-red" : i <= reached ? "text-navy" : "text-slate-400"}`}>
                    {cancelledAppointment && m === "consultation_booked"
                      ? t("status.appointmentCancelled")
                      : m === "new"
                        ? t("status.received")
                        : tv(STATUSES.find((s) => s.value === m)!.label)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </Card>

      {c.session_outcome === "interviewed" && <SessionFeedback c={c} onSent={reload} />}

    </>
  );
}

/** "No longer interested" candidates keep their account and can book a new call whenever they like. */
function BookAgain({ c, onRequested }: { c: Consultation; onRequested: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (open) return <BookingCalendar c={{ ...c, call_status: "none", preferred_call_at: null, suggested_call_at: null, requested_call_times: [] }} onRequested={onRequested} />;
  return (
    <div className="space-y-3 rounded-2xl bg-brand/5 px-5 py-5 text-center ring-1 ring-brand/20">
      <p className="text-lg font-black">{t("lost.title")}</p>
      <p className="text-sm text-slate-600">{t("lost.text")}</p>
      <Button onClick={() => setOpen(true)}>{t("lost.button")}</Button>
    </div>
  );
}

/** Leads added by the team (or older applications) may lack a country or WhatsApp number: ask for them on the home page. */
function CompleteProfile({ c, onSaved }: { c: Consultation; onSaved: () => void }) {
  const { t } = useI18n();
  const known = COUNTRIES.find((x) => x.name === c.country)?.code;
  const [country, setCountry] = useState(known ?? detectCountry());
  const [dialCountry, setDialCountry] = useState(known ?? detectCountry());
  const [phone, setPhone] = useState(c.whatsapp ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const parsed = phone.trim() ? parsePhoneNumberFromString(phone.trim(), dialCountry as CountryCode) : undefined;
  const valid = !!parsed?.isValid();
  const countryName = (code: string) => COUNTRIES.find((x) => x.code === code)?.name ?? code;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return setError(t("apply.phoneInvalid", { country: countryName(dialCountry) }));
    setSaving(true);
    const { error } = await supabase.rpc("update_my_profile", { p_full_name: c.full_name, p_whatsapp: parsed!.formatInternational(), p_country: countryName(country) });
    setSaving(false);
    if (error) return setError(error.message);
    onSaved();
  };

  return (
    <Card>
      <form onSubmit={save} className="space-y-4 px-5 py-5 sm:px-7">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
            <UserRound className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-lg font-black">{t("prof.title")}</h2>
            <p className="text-sm text-slate-500">{t("prof.text")}</p>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="prof-country">{t("set.country")}</label>
            <CountryPicker
              id="prof-country"
              value={country}
              onChange={(code) => {
                setCountry(code);
                if (!phone.trim()) setDialCountry(code);
              }}
              countries={COUNTRIES}
              searchPlaceholder={t("apply.searchCountry")}
            />
          </div>
          <div>
            <label className="label" htmlFor="prof-phone">{t("set.whatsapp")}</label>
            <div className="flex gap-2">
              <CountryPicker variant="dial" value={dialCountry} onChange={setDialCountry} countries={COUNTRIES} searchPlaceholder={t("apply.searchCountry")} ariaLabel={t("apply.countryCode")} className="w-28 shrink-0" />
              <input id="prof-phone" type="tel" inputMode="tel" dir="ltr" autoComplete="tel-national" required className="field min-w-0" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            {valid && <p className="mt-1 text-xs font-bold text-emerald-700">✓ {parsed!.formatInternational()}</p>}
          </div>
        </div>
        {error && <Alert>{error}</Alert>}
        <Button type="submit" loading={saving}>{t("prof.save")}</Button>
      </form>
    </Card>
  );
}

function SessionFeedback({ c, onSent }: { c: Consultation; onSent: () => void }) {
  const { t } = useI18n();
  const [rating, setRating] = useState(c.session_rating ?? 0);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState(false);
  if (c.session_rating) return <Alert tone="success">{t("fb.thanks")}</Alert>;

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!rating) return;
    setSending(true);
    await supabase.rpc("submit_session_feedback", { p_consultation_id: c.id, p_rating: rating, p_comment: comment });
    setSending(false);
    onSent();
  };

  return (
    <form onSubmit={send} className="space-y-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
      <p className="font-black">{t("fb.title")}</p>
      <div className="flex gap-1" role="radiogroup" aria-label={t("fb.title")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n}/5`}
            onClick={() => setRating(n)}
            className="rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Star className={`h-7 w-7 ${n <= rating ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />
          </button>
        ))}
      </div>
      <textarea rows={2} className="field" placeholder={t("fb.placeholder")} value={comment} onChange={(e) => setComment(e.target.value)} />
      <Button type="submit" loading={sending} disabled={!rating}>
        {t("fb.send")}
      </Button>
    </form>
  );
}

export function DocumentsPage() {
  const { c, docs, reload, userId } = useCandidate();
  const { t } = useI18n();
  const types = documentTypesFor(c.study_path);
  const progress = requiredProgress(c, docs);
  const known = new Set(types.map((x) => x.key));
  const other = docs.filter((d) => !d.doc_type || !known.has(d.doc_type));
  const callAt = c.call_status === "confirmed" ? c.preferred_call_at : c.requested_call_times[0];

  return (
    <Card>
      <div className="space-y-5 px-5 py-6 sm:px-7">
        <div>
          <h1 className="text-xl font-black sm:text-2xl">{t("docs.title")}</h1>
          {c.documents_due_at && progress.done < progress.total && (
            <p className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-sm font-bold text-amber-900 ring-1 ring-amber-200">
              {t("docs.dueBy", { date: formatSlot(c.documents_due_at, { hour: undefined, minute: undefined, weekday: "long", month: "long" }) })}
            </p>
          )}
          <p className="mt-1 text-sm text-slate-600">
            {t("docs.introA")}{" "}
            {callAt ? (
              <strong>{t("docs.beforeCallOn", { date: formatSlot(callAt, { weekday: "long", month: "long" }) })}</strong>
            ) : (
              t("docs.beforeCall")
            )}{" "}
            {t("docs.introB")}
          </p>
          <div className="mt-3 flex items-center gap-3">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all"
                style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 100}%` }}
              />
            </div>
            <span className="text-xs font-bold text-slate-600">{t("docs.requiredCount", { done: progress.done, total: progress.total })}</span>
          </div>
        </div>

        <ul className="space-y-3">
          {types.map((type) => (
            <DocumentSlot key={type.key} type={type} files={docs.filter((d) => d.doc_type === type.key)} c={c} userId={userId} onChange={reload} />
          ))}
          {other.length > 0 && <DocumentSlot type={{ key: "other", label: "", hint: "", required: false }} files={other} c={c} userId={userId} onChange={reload} />}
        </ul>
      </div>
    </Card>
  );
}

export function DocumentSlot({
  type,
  files,
  c,
  userId,
  onChange,
}: {
  type: DocumentType;
  files: DocumentRow[];
  c: Consultation;
  userId: string;
  onChange: () => void;
}) {
  const { t, tv } = useI18n();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const done = files.some((d) => d.review_status !== "rejected");
  const needsNew = files.length > 0 && !done;
  const label = type.key === "other" ? t("docs.other") : tv(type.label);
  const hint = type.key === "other" ? t("docs.otherHint") : tv(type.hint);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setError("");
    setUploading(true);
    try {
      for (const file of Array.from(list)) {
        if (file.size > 10 * 1024 * 1024) throw new Error(t("docs.tooBig", { name: file.name }));
        const safe = file.name.replace(/[^\w.\-]+/g, "_");
        const path = `${userId}/${c.id}/${Date.now()}-${safe}`;
        const up = await supabase.storage.from("documents").upload(path, file);
        if (up.error) throw up.error;
        const ins = await supabase.from("documents").insert({
          consultation_id: c.id,
          user_id: userId,
          file_path: path,
          file_name: file.name,
          doc_type: type.key === "other" ? null : type.key,
        });
        if (ins.error) throw ins.error;
      }
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("docs.uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const open = async (d: DocumentRow) => {
    const { data } = await supabase.storage.from("documents").createSignedUrl(d.file_path, 60);
    if (data) window.open(data.signedUrl, "_blank", "noopener");
  };

  const remove = async (d: DocumentRow) => {
    if (!confirm(t("docs.confirmDelete", { name: d.file_name }))) return;
    await supabase.storage.from("documents").remove([d.file_path]);
    const { error } = await supabase.from("documents").delete().eq("id", d.id);
    if (error) return setError(error.message);
    onChange();
  };

  const fileInput = (camera: boolean) => (
    <input
      type="file"
      multiple={!camera}
      className="sr-only"
      accept={camera ? "image/*" : ".pdf,.jpg,.jpeg,.png,.heic,.doc,.docx"}
      capture={camera ? "environment" : undefined}
      disabled={uploading}
      onChange={(e) => {
        upload(e.target.files);
        e.target.value = "";
      }}
    />
  );

  return (
    <li
      className={`rounded-2xl border-2 px-4 py-3 ${
        needsNew ? "border-brand-red/30 bg-brand-red/5" : done ? "border-emerald-200 bg-emerald-50/40" : "border-slate-100 bg-white"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          {needsNew ? (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-brand-red" />
          ) : done ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          ) : (
            <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
          )}
          <div>
            <p className="font-bold">
              {label}{" "}
              {type.required ? (
                <span className="ms-1 rounded-full bg-brand-red/10 px-2 py-0.5 text-[11px] font-bold text-brand-red">{t("docs.required")}</span>
              ) : (
                <span className="ms-1 text-xs font-normal text-slate-400">{t("docs.optional")}</span>
              )}
            </p>
            <p className="text-xs text-slate-500">{hint}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Phones open the camera directly; hidden on larger screens. */}
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-brand px-3 py-1.5 text-sm font-bold text-white focus-within:ring-2 focus-within:ring-brand focus-within:ring-offset-2 md:hidden">
            <Camera className="h-4 w-4" /> {t("docs.takePhoto")}
            {fileInput(true)}
          </label>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-sm font-bold text-brand ring-1 ring-slate-200 hover:bg-brand/5 focus-within:ring-2 focus-within:ring-brand">
            <Upload className="h-4 w-4" /> {uploading ? t("docs.uploading") : done ? t("docs.addFile") : t("docs.upload")}
            {fileInput(false)}
          </label>
        </div>
      </div>
      {files.length > 0 && (
        <ul className="mt-2 space-y-1.5 ps-8">
          {files.map((d) => (
            <li key={d.id} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <button onClick={() => open(d)} className="flex min-w-0 items-center gap-2 text-navy hover:underline">
                  <FileText className="h-4 w-4 shrink-0 text-slate-400" /> <span className="truncate">{d.file_name}</span>
                </button>
                <span className="flex shrink-0 items-center gap-2">
                  <ReviewBadge status={d.review_status} />
                  <button aria-label={t("docs.delete", { name: d.file_name })} onClick={() => remove(d)} className="text-slate-400 hover:text-brand-red">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </span>
              </div>
              {d.review_status === "rejected" && d.review_note && <p className="mt-0.5 text-xs font-semibold text-brand-red">“{d.review_note}”</p>}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="mt-2">
          <Alert>{error}</Alert>
        </div>
      )}
    </li>
  );
}

function ReviewBadge({ status }: { status: DocumentRow["review_status"] }) {
  const { t } = useI18n();
  if (status === "approved")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
        <CheckCircle2 className="h-3 w-3" /> {t("docs.approved")}
      </span>
    );
  if (status === "rejected")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-brand-red/10 px-2 py-0.5 text-[11px] font-bold text-brand-red">
        <AlertCircle className="h-3 w-3" /> {t("docs.rejected")}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
      <Clock className="h-3 w-3" /> {t("docs.pending")}
    </span>
  );
}

export function InvitePage() {
  const { c } = useCandidate();
  const { t, tv } = useI18n();
  const [friends, setFriends] = useState<{ first_name: string; created_at: string; status: string }[] | null>(null);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/?ref=${c.referral_code}`;

  useEffect(() => {
    supabase.rpc("my_referrals", { p_consultation_id: c.id }).then(({ data }) => setFriends(data ?? []));
  }, [c.id]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard blocked — the link is still selectable
    }
  };

  return (
    <Card>
      <div className="space-y-6 px-5 py-6 sm:px-7">
        <div className="flex items-start gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand">
            <Gift className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-xl font-black sm:text-2xl">{t("ref.title")}</h1>
            <p className="mt-1 text-sm text-slate-600">{t("ref.sub")}</p>
          </div>
        </div>

        <div>
          <label className="label" htmlFor="ref-link">
            {t("ref.yourLink")}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="ref-link" readOnly dir="ltr" className="field font-semibold" value={link} onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={copy}>
              <Copy className="h-4 w-4" /> {copied ? t("ref.copied") : t("ref.copy")}
            </Button>
          </div>
          <a
            href={waLink("", t("ref.shareText", { link }))}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-[#25D366] px-5 text-sm font-extrabold text-white shadow-sm hover:brightness-95"
          >
            <MessageCircle className="h-4 w-4" /> {t("ref.share")}
          </a>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-extrabold">{t("ref.friends")}</h2>
          {!friends ? (
            <Spinner />
          ) : friends.length === 0 ? (
            <p className="text-sm text-slate-500">{t("ref.none")}</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-2xl bg-mist px-4">
              {friends.map((f, i) => (
                <li key={i} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="font-bold">{f.first_name}</span>
                  <span className="text-xs text-slate-500">
                    {t("ref.applied", { date: formatSlot(f.created_at, { hour: undefined, minute: undefined, weekday: undefined }) })} ·{" "}
                    {f.status === "new" ? t("status.received") : tv(statusLabel(f.status as Consultation["status"]))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}

/** "Study English Online": the live online programmes, with classes, weeks and offers for those that have them. */
function OnlineEnglishProgrammes() {
  const withDetails = ONLINE_ENGLISH.filter((p) => p.details);
  return (
    <section className="space-y-5">
      <div>
        <p className="text-xs font-black uppercase tracking-wider text-brand">Study English Online</p>
        <h2 className="mt-1 text-xl font-black text-navy">Online English programmes</h2>
        <p className="mt-1 text-sm text-slate-500">Live classes online with a London school. Your adviser will help you choose the right programme and level.</p>
      </div>

      <div className="mobile-scroll overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm" role="region" aria-label="Online English programmes" tabIndex={0}>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-[#092553] text-xs text-white">
            <tr>
              {["Programme", "Duration", "Level", "Schedule", "Price"].map((h) => (
                <th key={h} className="whitespace-nowrap px-4 py-3 font-bold">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ONLINE_ENGLISH.map((p, i) => (
              <tr key={p.name} className={i % 2 ? "bg-slate-50" : "bg-white"}>
                <td className="px-4 py-3 font-black text-navy">{p.name}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-700">{p.duration}</td>
                <td className="whitespace-nowrap px-4 py-3 text-slate-700">{p.level ?? "All levels"}</td>
                <td className="px-4 py-3 text-slate-600">{p.schedule ?? "—"}</td>
                <td className="whitespace-nowrap px-4 py-3 font-bold text-slate-700">{p.price ?? "Ask your adviser"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {withDetails.map((p) => {
        const d = p.details!;
        const offerOn = d.offer && Date.now() < new Date(d.offer.until).getTime();
        return (
          <article key={p.name} className="space-y-4 rounded-2xl border-2 border-violet-200 bg-white p-5 shadow-sm">
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-brand">{p.duration}</p>
              <h3 className="mt-1 text-lg font-black text-navy">{p.name}</h3>
              {p.schedule && <p className="text-sm text-slate-500">{p.schedule}</p>}
            </div>
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-400">Classes</p>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                {d.classes.map((cls) => (
                  <li key={cls} className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-100">{cls}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-400">Number of weeks</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {d.weeks.map((w) => (
                  <span key={w} className="rounded-full bg-violet-50 px-3.5 py-1.5 text-sm font-black text-brand ring-1 ring-violet-200">{w}w</span>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">{d.weeksNote}</p>
            </div>
            {offerOn && d.offer && (
              <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-900 ring-1 ring-rose-200">
                <p className="text-[10px] font-black uppercase tracking-wider">Special offer</p>
                <p className="mt-1 font-black">{d.offer.title}</p>
                <p>{d.offer.text}</p>
              </div>
            )}
          </article>
        );
      })}

      <p className="rounded-xl bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 ring-1 ring-amber-200">
        Prices, schedules and availability are confirmed by your adviser before enrolment.
      </p>
    </section>
  );
}
