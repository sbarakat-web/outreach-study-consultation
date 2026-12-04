import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Columns3, GripVertical, Mail, Phone, Plus, Save, School, Table2, Trash2, UserPlus, X } from "lucide-react";
import { Link } from "react-router-dom";
import { STATUSES as LEAD_STATUSES } from "../../lib/options";
import type { Status as LeadStatus } from "../../lib/types";
import { supabase } from "../../lib/supabase";
import { Alert, Button, Card, Spinner } from "../../components/ui";
import { PageTitle } from "../../components/dash";

const SOURCE = "school_visa_process";
const STATUSES = [
  { value: "reviewing", label: "Reviewing", style: "bg-blue-500 text-white", column: "bg-blue-50 ring-blue-200", dot: "bg-blue-500", hint: "School is reviewing the application" },
  { value: "fee_paid", label: "Fee Paid", style: "bg-amber-500 text-white", column: "bg-amber-50 ring-amber-200", dot: "bg-amber-500", hint: "Fee paid, waiting for the visa decision" },
  { value: "approved", label: "Approved", style: "bg-emerald-500 text-white", column: "bg-emerald-50 ring-emerald-200", dot: "bg-emerald-500", hint: "Visa approved" },
  { value: "not_approved", label: "Not Approved", style: "bg-red-500 text-white", column: "bg-red-50 ring-red-200", dot: "bg-red-500", hint: "Not approved" },
] as const;
// The main path; Not Approved is a separate outcome reachable from any step.
const PATH: ProcessStatus[] = ["reviewing", "fee_paid", "approved"];
const VIEW_KEY = "school_visa_view";

type ProcessStatus = (typeof STATUSES)[number]["value"];
interface ProcessRow {
  id: string;
  full_name: string;
  email: string;
  whatsapp: string | null;
  admin_notes: string | null;
  tracking: Record<string, string>;
  created_at: string;
  updated_at: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const statusOf = (row: ProcessRow) => {
  const v = row.tracking?.school_status;
  return (STATUSES.some((s) => s.value === v) ? v : "reviewing") as ProcessStatus;
};
const statusMeta = (status: ProcessStatus) => STATUSES.find((s) => s.value === status) ?? STATUSES[0];
// Never throw on an unexpected value: one bad record must not blank the whole page.
const updatedLabel = (iso: unknown) => {
  const d = new Date(String(iso ?? ""));
  return isNaN(d.getTime()) ? "—" : new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "short" }).format(d).replace(",", "");
};
const appliedLabel = (raw: unknown) => {
  const value = String(raw ?? "");
  const [year, month, day] = value.slice(0, 10).split("-");
  return year && month && day ? `${day}/${month}/${year}` : value;
};

/** Manual-only school and visa pipeline. These records never enter lead communications. */
export function SchoolVisaProcess() {
  const [rows, setRows] = useState<ProcessRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [moved, setMoved] = useState<{ id: string; name: string; already?: boolean } | null>(null);
  const [view, setView] = useState<"board" | "table">(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "board";
    } catch {
      return "board";
    }
  });
  const pickView = (v: "board" | "table") => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode */
    }
  };

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("consultations").select("id, full_name, email, whatsapp, admin_notes, tracking, created_at, updated_at").order("created_at", { ascending: false }).limit(5000);
    if (error) setError(error.message);
    setRows(
      ((data as ProcessRow[]) ?? [])
        .filter((row) => row.tracking?.source === SOURCE)
        .map((row) => ({ ...row, full_name: row.full_name ?? "", email: row.email ?? "", tracking: row.tracking ?? {} })),
    );
  }, []);

  useEffect(() => {
    load();
    const channel = supabase.channel("school-visa-process").on("postgres_changes", { event: "*", schema: "public", table: "consultations" }, load).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [load]);

  const update = async (row: ProcessRow, fields: { status?: ProcessStatus; comment?: string; phone?: string }) => {
    setError("");
    const changes: Record<string, unknown> = {};
    if (fields.status) changes.tracking = { ...row.tracking, school_status: fields.status };
    if (fields.comment !== undefined) {
      changes.admin_notes = fields.comment.trim() || null;
      changes.tracking = { ...((changes.tracking as Record<string, string>) ?? row.tracking), school_comment_updated_at: new Date().toISOString() };
    }
    if (fields.phone !== undefined) changes.whatsapp = fields.phone.trim() || null;
    const { error } = await supabase.from("consultations").update(changes).eq("id", row.id);
    if (error) setError(error.message);
    else load();
  };

  // Move a candidate out of School / Visa Process into the main Leads list, with the lead status chosen.
  // From then on they are a normal lead (emails, reminders, booking invitations apply). Comment and number are kept.
  const moveToLeads = async (row: ProcessRow, status: LeadStatus) => {
    setError("");
    setMoved(null);
    const label = LEAD_STATUSES.find((s) => s.value === status)?.label ?? status;
    if (!window.confirm(`Move ${row.full_name} to Leads as "${label}"?\n\nThey will leave School / Visa Process and become a normal lead, so the app can email them (reminders, booking invitations).`)) return;
    const { data: same } = await supabase.from("consultations").select("id, tracking").eq("email", row.email.trim().toLowerCase()).limit(20);
    const existing = ((same as { id: string; tracking: Record<string, string> | null }[]) ?? []).find((r) => r.id !== row.id && r.tracking?.source !== SOURCE);
    if (existing) {
      setMoved({ id: existing.id, name: row.full_name, already: true });
      return;
    }
    const { error } = await supabase
      .from("consultations")
      .update({ status, tracking: { ...row.tracking, source: "admin", moved_from: SOURCE, moved_from_school_at: new Date().toISOString() } })
      .eq("id", row.id);
    if (error) return setError(error.code === "23505" ? `${row.email} is already in Leads.` : error.message);
    setMoved({ id: row.id, name: row.full_name });
    load();
  };

  const remove = async (row: ProcessRow) => {
    if (!window.confirm(`Remove ${row.full_name} from School / Visa Process?`)) return;
    const { error } = await supabase.from("consultations").delete().eq("id", row.id);
    if (error) setError(error.message);
    else load();
  };

  return (
    <div className="space-y-6">
      <PageTitle
        actions={
          <span className="flex flex-wrap items-center gap-2">
            <span className="inline-flex rounded-full bg-slate-100 p-1 text-xs font-bold" role="tablist" aria-label="View">
              {(
                [
                  ["board", "Board", Columns3],
                  ["table", "Table", Table2],
                ] as const
              ).map(([key, label, Icon]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={view === key}
                  onClick={() => pickView(key)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${view === key ? "bg-white text-brand shadow-sm" : "text-slate-500 hover:text-navy"}`}
                >
                  <Icon className="h-3.5 w-3.5" /> {label}
                </button>
              ))}
            </span>
            <Button onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" /> Add application
            </Button>
          </span>
        }
      >
        School / Visa Process
      </PageTitle>

      <div className="flex items-start gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
        <School className="mt-0.5 h-5 w-5 shrink-0" />
        <p><strong>Manual records only.</strong> Candidates here already started their school process. The app will not send them emails, WhatsApp messages, reminders, or booking invitations.</p>
      </div>

      {error && <Alert>{error}</Alert>}
      {moved && (
        <Alert tone={moved.already ? "info" : "success"}>
          {moved.already ? `${moved.name} already has a lead with this email, so nothing was moved.` : `${moved.name} is now in Leads.`}{" "}
          <Link to={`/admin?lead=${moved.id}`} className="font-bold underline">
            Open the lead
          </Link>
        </Alert>
      )}
      {adding && <AddApplication onClose={() => setAdding(false)} onAdded={() => { setAdding(false); load(); }} />}

      {!rows ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Card>
          <div className="px-6 py-12 text-center">
            <School className="mx-auto h-9 w-9 text-slate-300" />
            <p className="mt-3 font-black">No school applications yet</p>
            <p className="mt-1 text-sm text-slate-500">Add the first candidate manually. Nothing will be sent to them.</p>
          </div>
        </Card>
      ) : view === "board" ? (
        <ProcessBoard rows={rows} onUpdate={update} onRemove={remove} onMoveToLeads={moveToLeads} />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="whitespace-nowrap px-3 py-2.5">Applied Date</th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Email</th>
                  <th className="px-3 py-2.5">Number</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Comment</th>
                  <th className="px-2 py-2.5">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <ProcessTableRow key={row.id} row={row} onUpdate={update} onRemove={remove} onMoveToLeads={moveToLeads} />
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

function ProcessTableRow({ row, onUpdate, onRemove, onMoveToLeads }: { row: ProcessRow; onUpdate: (row: ProcessRow, fields: { status?: ProcessStatus; comment?: string; phone?: string }) => Promise<void>; onRemove: (row: ProcessRow) => void; onMoveToLeads: MoveFn }) {
  const [comment, setComment] = useState(row.admin_notes ?? "");
  const [phone, setPhone] = useState(row.whatsapp ?? "");
  const [saving, setSaving] = useState(false);
  const status = statusOf(row);
  const meta = statusMeta(status);
  const saveComment = async () => {
    if (comment.trim() === (row.admin_notes ?? "").trim()) return;
    setSaving(true);
    await onUpdate(row, { comment });
    setSaving(false);
  };
  const savePhone = async () => {
    if (phone.trim() !== (row.whatsapp ?? "").trim()) await onUpdate(row, { phone });
  };
  return (
    <tr className="align-top hover:bg-slate-50/60">
      <td className="whitespace-nowrap px-3 py-3 font-semibold text-slate-600">{appliedLabel(row.tracking.school_applied_date || row.created_at)}</td>
      <td className="max-w-32 px-3 py-3 font-black leading-tight text-navy">{row.full_name}</td>
      <td className="max-w-40 break-all px-3 py-3"><a className="text-brand hover:underline" href={`mailto:${row.email}`}>{row.email}</a></td>
      <td className="w-32 px-3 py-2"><input className="field min-h-8 px-2 py-1.5 text-xs" type="tel" placeholder="+356…" value={phone} onChange={(e) => setPhone(e.target.value)} onBlur={savePhone} aria-label={`Number for ${row.full_name}`} /></td>
      <td className="whitespace-nowrap px-3 py-3">
        <select
          aria-label={`Status for ${row.full_name}`}
          value={status}
          onChange={(e) => onUpdate(row, { status: e.target.value as ProcessStatus })}
          className={`cursor-pointer rounded-full border-0 px-3 py-1.5 text-xs font-black outline-none ring-2 ring-transparent focus:ring-navy/20 ${meta.style}`}
        >
          {STATUSES.map((option) => <option key={option.value} value={option.value} className="bg-white text-navy">{option.label}</option>)}
        </select>
      </td>
      <td className="min-w-48 px-3 py-2">
        <div className="flex items-start gap-1">
          <textarea rows={2} className="field min-h-12 resize-y px-2 py-1.5 text-xs" placeholder="Add a comment…" value={comment} onChange={(e) => setComment(e.target.value)} onBlur={saveComment} />
          {saving && <Save className="mt-2 h-4 w-4 animate-pulse text-brand" />}
        </div>
        <p className="mt-1 whitespace-nowrap text-[9px] text-slate-400">Last updated: {updatedLabel(row.tracking.school_comment_updated_at || row.updated_at)}</p>
      </td>
      <td className="px-2 py-3">
        <div className="flex items-center gap-1">
        <MoveToLeads row={row} onMove={onMoveToLeads} />
        <button type="button" aria-label={`Remove ${row.full_name}`} onClick={() => onRemove(row)} className="rounded-full p-1.5 text-slate-400 hover:bg-red-50 hover:text-brand-red">
          <Trash2 className="h-4 w-4" />
        </button>
        </div>
      </td>
    </tr>
  );
}

function AddApplication({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(today());
  const [status, setStatus] = useState<ProcessStatus>("reviewing");
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    const { data, error } = await supabase.functions.invoke("admin-school-process", {
      body: { full_name: name.trim(), email: email.trim().toLowerCase(), whatsapp: phone.trim(), applied_date: date, status, comment: comment.trim() },
    });
    setSaving(false);
    if (error || data?.error) return setError(data?.error ?? error?.message ?? "The application could not be saved");
    onAdded();
  };
  return (
    <Card>
      <form onSubmit={submit} className="space-y-4 px-5 py-6 sm:px-7">
        <div className="flex items-center justify-between gap-3">
          <div><h2 className="text-lg font-black">Add school application</h2><p className="text-xs text-slate-500">Saved internally only. No message will be sent.</p></div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1"><span className="text-xs font-bold text-slate-500">Applied Date *</span><input required type="date" className="field" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="space-y-1"><span className="text-xs font-bold text-slate-500">Status *</span><select className="field" value={status} onChange={(e) => setStatus(e.target.value as ProcessStatus)}>{STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
          <label className="space-y-1"><span className="text-xs font-bold text-slate-500">Name *</span><input required className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Candidate name" /></label>
          <label className="space-y-1"><span className="text-xs font-bold text-slate-500">Email *</span><input required type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="candidate@email.com" /></label>
          <label className="space-y-1"><span className="text-xs font-bold text-slate-500">Number / WhatsApp</span><input type="tel" className="field" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+356…" /></label>
        </div>
        <label className="block space-y-1"><span className="text-xs font-bold text-slate-500">Comment</span><textarea rows={3} className="field resize-y" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="School, programme, visa notes…" /></label>
        {error && <Alert>{error}</Alert>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" loading={saving}>Add application</Button></div>
      </form>
    </Card>
  );
}

type UpdateFn = (row: ProcessRow, fields: { status?: ProcessStatus; comment?: string; phone?: string }) => Promise<void>;
type MoveFn = (row: ProcessRow, status: LeadStatus) => void;

/** "Move to Leads…": pick the lead status; the page confirms before moving. */
function MoveToLeads({ row, onMove, compact = false }: { row: ProcessRow; onMove: MoveFn; compact?: boolean }) {
  return (
    <label className={`relative inline-flex items-center gap-1 rounded-full bg-navy font-bold text-white hover:bg-navy/90 ${compact ? "px-2 py-1 text-[11px]" : "px-2.5 py-1.5 text-xs"}`}>
      <UserPlus className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden />
      <span className="whitespace-nowrap">To Leads</span>
      <select
        aria-label={`Move ${row.full_name} to Leads`}
        title="Move to the main Leads list"
        value=""
        onChange={(e) => e.target.value && onMove(row, e.target.value as LeadStatus)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        <option value="">Move to Leads as…</option>
        {LEAD_STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Board: one column per step. Drag a card to another column, or use Back / Next / Move to. */
function ProcessBoard({ rows, onUpdate, onRemove, onMoveToLeads }: { rows: ProcessRow[]; onUpdate: UpdateFn; onRemove: (row: ProcessRow) => void; onMoveToLeads: MoveFn }) {
  const [over, setOver] = useState<ProcessStatus | null>(null);
  const move = (id: string, status: ProcessStatus) => {
    const row = rows.find((r) => r.id === id);
    if (row && statusOf(row) !== status) onUpdate(row, { status });
  };
  return (
    <div className="space-y-3">
      {/* Steps overview */}
      <ol className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
        {PATH.map((s, i) => (
          <li key={s} className="flex items-center gap-2">
            {i > 0 && <ArrowRight className="h-3.5 w-3.5 text-slate-300" />}
            <span className="inline-flex items-center gap-1.5">
              <span className={`grid h-5 w-5 place-items-center rounded-full text-[10px] text-white ${statusMeta(s).dot}`}>{i + 1}</span>
              {statusMeta(s).label}
            </span>
          </li>
        ))}
        <li className="ml-1 text-slate-400">· or Not Approved</li>
      </ol>

      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        <div className="grid min-w-[960px] grid-cols-4 gap-3">
          {STATUSES.map((col) => {
            const items = rows.filter((r) => statusOf(r) === col.value);
            return (
              <section
                key={col.value}
                aria-label={col.label}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOver(col.value);
                }}
                onDragLeave={() => setOver((o) => (o === col.value ? null : o))}
                onDrop={(e) => {
                  e.preventDefault();
                  setOver(null);
                  move(e.dataTransfer.getData("text/plain"), col.value);
                }}
                className={`flex min-h-[24rem] flex-col rounded-3xl p-3 ring-1 transition ${col.column} ${over === col.value ? "ring-2 ring-brand" : ""}`}
              >
                <header className="mb-3 flex items-center justify-between gap-2 px-1">
                  <span className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} />
                    <span className="text-sm font-black text-navy">{col.label}</span>
                  </span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-xs font-black text-slate-600 ring-1 ring-slate-200">{items.length}</span>
                </header>
                <p className="mb-2 px-1 text-[11px] text-slate-500">{col.hint}</p>
                <ul className="flex-1 space-y-2">
                  {items.map((row) => (
                    <ProcessCard key={row.id} row={row} onMove={(s) => onUpdate(row, { status: s })} onUpdate={onUpdate} onRemove={onRemove} onMoveToLeads={onMoveToLeads} />
                  ))}
                  {items.length === 0 && <li className="rounded-2xl border-2 border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-400">Drop a card here</li>}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function ProcessCard({ row, onMove, onUpdate, onRemove, onMoveToLeads }: { row: ProcessRow; onMove: (s: ProcessStatus) => void; onUpdate: UpdateFn; onRemove: (row: ProcessRow) => void; onMoveToLeads: MoveFn }) {
  const status = statusOf(row);
  const step = PATH.indexOf(status);
  const prev = step > 0 ? PATH[step - 1] : status === "not_approved" ? "reviewing" : null;
  const next = step >= 0 && step < PATH.length - 1 ? PATH[step + 1] : null;
  const [editing, setEditing] = useState(false);
  const [comment, setComment] = useState(row.admin_notes ?? "");
  const saveComment = async () => {
    setEditing(false);
    if (comment.trim() !== (row.admin_notes ?? "").trim()) await onUpdate(row, { comment });
  };
  return (
    <li
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", row.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className="group cursor-grab rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200 transition hover:shadow-md active:cursor-grabbing"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate font-black text-navy">{row.full_name}</p>
          <p className="text-[11px] font-semibold text-slate-400">Applied {appliedLabel(row.tracking.school_applied_date || row.created_at)}</p>
        </div>
        <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 group-hover:text-slate-400" />
      </div>

      {/* Progress along the main path */}
      <div className="mt-2 flex gap-1" aria-hidden>
        {PATH.map((s, i) => (
          <span key={s} className={`h-1.5 flex-1 rounded-full ${status === "not_approved" ? "bg-red-200" : i <= step ? statusMeta(status).dot : "bg-slate-100"}`} />
        ))}
      </div>

      <div className="mt-2 space-y-0.5 text-[11px]">
        <a href={`mailto:${row.email}`} className="flex items-center gap-1 truncate text-brand hover:underline">
          <Mail className="h-3 w-3 shrink-0" /> {row.email}
        </a>
        {row.whatsapp && (
          <a href={`https://wa.me/${row.whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-slate-500 hover:text-brand">
            <Phone className="h-3 w-3 shrink-0" /> {row.whatsapp}
          </a>
        )}
      </div>

      {editing ? (
        <textarea
          autoFocus
          rows={3}
          className="field mt-2 min-h-0 px-2 py-1.5 text-xs"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          onBlur={saveComment}
          onKeyDown={(e) => e.key === "Escape" && (setComment(row.admin_notes ?? ""), setEditing(false))}
          placeholder="School, programme, visa notes…"
        />
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="mt-2 block w-full rounded-lg bg-slate-50 px-2 py-1.5 text-left text-[11px] text-slate-600 hover:bg-slate-100">
          {row.admin_notes ? <span className="line-clamp-3 whitespace-pre-line">{row.admin_notes}</span> : <span className="text-slate-400">+ Add comment</span>}
        </button>
      )}

      <div className="mt-2 flex items-center gap-1">
        {prev && (
          <button type="button" onClick={() => onMove(prev)} title={`Back to ${statusMeta(prev).label}`} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50">
            <ArrowLeft className="h-3 w-3" /> Back
          </button>
        )}
        {next && (
          <button type="button" onClick={() => onMove(next)} className="inline-flex items-center gap-1 rounded-full bg-brand px-2.5 py-1 text-[11px] font-bold text-white hover:bg-brand/90">
            {statusMeta(next).label} <ArrowRight className="h-3 w-3" />
          </button>
        )}
        <select
          aria-label={`Move ${row.full_name} to`}
          value=""
          onChange={(e) => e.target.value && onMove(e.target.value as ProcessStatus)}
          className="ml-auto max-w-[6.5rem] rounded-full border-0 bg-slate-50 py-1 pl-2 pr-6 text-[11px] font-bold text-slate-500 ring-1 ring-slate-200"
        >
          <option value="">Move to…</option>
          {STATUSES.filter((s) => s.value !== status).map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <button type="button" aria-label={`Remove ${row.full_name}`} onClick={() => onRemove(row)} className="rounded-full p-1 text-slate-300 hover:bg-red-50 hover:text-brand-red">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <p className="text-[9px] text-slate-400">Updated {updatedLabel(row.tracking.school_comment_updated_at || row.updated_at)}</p>
        <MoveToLeads row={row} onMove={onMoveToLeads} compact />
      </div>
    </li>
  );
}
