import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { ArrowLeft, CheckCircle2, Loader2, Mail, PhoneMissed, UserX, XCircle } from "lucide-react";

export type Outcome = "interviewed" | "no_attendance" | "no_longer_interested" | "missed_call";
export type OutcomeEmail = { subject: string; message: string };

/** The apology the presenter previews (and can edit) before it is emailed. */
export const missedCallEmail = (name: string): OutcomeEmail => {
  const first = name.trim().split(/\s+/)[0] || "there";
  return {
    subject: `${first}, our apologies — please choose a new time for your call`,
    message: [
      `Hi ${first},`,
      "We're very sorry — we missed your call with you today, and we apologise for the inconvenience.",
      "We'd love to reschedule. Please click the button below and choose a new date and time for your free 20-minute call on your dashboard, just like when you first applied. Only free times are shown, and we'll confirm it with your Google Meet link.",
      "Thank you for your patience and understanding.",
      "Kind regards,\nThe Outreach team — Study in Malta",
    ].join("\n\n"),
  };
};

/**
 * "Complete session" dialog. `onOutcome` is called synchronously from the click so the
 * caller can act on it straight away. "Missed call" first shows the apology email to preview and edit.
 */
export function CompleteDialog({
  open,
  onOpenChange,
  name,
  hasProgramme,
  initialComment = "",
  busy,
  onOutcome,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  hasProgramme: boolean;
  initialComment?: string;
  busy: boolean;
  onOutcome: (outcome: Outcome, comment: string, email?: OutcomeEmail) => void;
}) {
  const [comment, setComment] = useState(initialComment);

  // Pick up notes typed during the presentation when the dialog opens.
  useEffect(() => {
    if (open && !comment && initialComment) setComment(initialComment);
  }, [open, initialComment]);

  const finish = (outcome: Outcome) => onOutcome(outcome, comment);
  const [confirming, setConfirming] = useState(false);
  const [missed, setMissed] = useState<OutcomeEmail | null>(null);

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#031128]/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[61] max-h-[90svh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl outline-none">
          <div>
            <Dialog.Title className="text-xl font-black text-[#092553]">Complete session with {name}</Dialog.Title>
            <Dialog.Description className="text-sm text-slate-600">Choose the real outcome of this booked call.</Dialog.Description>
          </div>
          {missed ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-900">
                <PhoneMissed className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  <strong>Missed call.</strong> Check the email below, edit it if needed, then send. {name} goes back to choosing a new date and time on
                  their dashboard. Nothing is sent on WhatsApp.
                </span>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="missed-subject" className="text-sm font-bold text-[#092553]">
                  Subject
                </label>
                <input id="missed-subject" className="field" value={missed.subject} onChange={(e) => setMissed({ ...missed, subject: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="missed-message" className="text-sm font-bold text-[#092553]">
                  Message
                </label>
                <textarea
                  id="missed-message"
                  rows={11}
                  className="field"
                  value={missed.message}
                  onChange={(e) => setMissed({ ...missed, message: e.target.value })}
                />
                <p className="text-xs text-slate-500">
                  The email ends with a button <strong>“📅 Choose a new date and time”</strong> that opens their dashboard calendar.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  disabled={busy}
                  onClick={() => setMissed(null)}
                  className="inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 disabled:opacity-60"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <button
                  disabled={busy || !missed.subject.trim() || !missed.message.trim()}
                  onClick={() => onOutcome("missed_call", comment, { subject: missed.subject.trim(), message: missed.message.trim() })}
                  className="inline-flex items-center gap-2 rounded-full bg-[#092553] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#153d77] disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />} Send email
                </button>
              </div>
            </div>
          ) : (
          <>
          <div className="space-y-1.5">
            <label htmlFor="session-comment" className="text-sm font-bold text-[#092553]">
              Session comment
            </label>
            <textarea
              id="session-comment"
              rows={4}
              className="field"
              placeholder="Add the candidate's questions, decision, attendance note, or next steps…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
            <p className="text-xs text-slate-500">This comment will be saved with the candidate and shown in the destination admin table.</p>
          </div>

          <button
            disabled={busy}
            onClick={() => setConfirming(true)}
            className="flex w-full items-center gap-3 rounded-2xl bg-emerald-600 px-4 py-4 text-left text-white outline-none hover:bg-emerald-700 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <CheckCircle2 className="h-6 w-6" />}
            <span>
              <span className="block font-black">Interviewed</span>
              <span className="text-sm text-white/85">
                {hasProgramme ? "Move to document upload and email the presentation PDF" : "Move to document upload; programme can be selected later"}
              </span>
            </span>
          </button>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              disabled={busy}
              onClick={() => finish("no_attendance")}
              className="flex items-center gap-3 rounded-2xl border-2 border-amber-300 px-4 py-3 text-left text-amber-900 outline-none hover:bg-amber-50 focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-60"
            >
              <UserX className="h-5 w-5 shrink-0" />
              <span>
                <span className="block font-black">No show</span>
                <span className="text-xs">Candidate did not join</span>
              </span>
            </button>
            <button
              disabled={busy}
              onClick={() => finish("no_longer_interested")}
              className="flex items-center gap-3 rounded-2xl border-2 border-rose-300 px-4 py-3 text-left text-rose-900 outline-none hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-400 disabled:opacity-60"
            >
              <XCircle className="h-5 w-5 shrink-0" />
              <span>
                <span className="block font-black">No Longer Interested</span>
                <span className="text-xs">Close this candidate's active journey</span>
              </span>
            </button>
          </div>
          <button
            disabled={busy}
            onClick={() => setMissed(missedCallEmail(name))}
            className="flex w-full items-center gap-3 rounded-2xl border-2 border-sky-300 px-4 py-3 text-left text-sky-900 outline-none hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-60"
          >
            <PhoneMissed className="h-5 w-5 shrink-0" />
            <span>
              <span className="block font-black">Missed call</span>
              <span className="text-xs">We missed the call: preview an apology email, then they choose a new date and time</span>
            </span>
          </button>
          </>
          )}

          <AlertDialog.Root open={confirming} onOpenChange={setConfirming}>
            <AlertDialog.Portal>
              <AlertDialog.Overlay className="fixed inset-0 z-[70] bg-[#031128]/50" />
              <AlertDialog.Content className="fixed left-1/2 top-1/2 z-[71] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-2xl bg-white p-6 shadow-2xl outline-none">
                <AlertDialog.Title className="text-lg font-black text-[#092553]">Move {name} to Interviewed?</AlertDialog.Title>
                <AlertDialog.Description className="text-sm text-slate-600">
                  {hasProgramme
                    ? "They move to document upload, and we email them their personalised presentation PDF with a dashboard link."
                    : "They move to document upload. No PDF is sent because no programme is selected — you can choose one later."}
                </AlertDialog.Description>
                <div className="flex justify-end gap-2">
                  <AlertDialog.Cancel className="rounded-full px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100">Cancel</AlertDialog.Cancel>
                  <AlertDialog.Action
                    onClick={() => finish("interviewed")}
                    className="rounded-full bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                  >
                    Move to Interviewed
                  </AlertDialog.Action>
                </div>
              </AlertDialog.Content>
            </AlertDialog.Portal>
          </AlertDialog.Root>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
