import { useState } from "react";
import { Check, X } from "lucide-react";
import { AREAS, ENGLISH_COURSES, ENGLISH_PROVIDERS, LEVEL_STYLE, PROGRAMMES, programmeValue, type Level } from "../sessions/data";

const LEVELS: Level[] = ["diploma", "bachelor", "master"];
const LEVEL_NAME: Record<Level, string> = { diploma: "Diploma", bachelor: "Bachelor's", master: "Master's" };

/** Which category a saved course value belongs to (so an existing choice opens on its category). */
const categoryOf = (value: string) => {
  if (!value) return "";
  if (ENGLISH_COURSES.some((c) => c.value === value)) return "english";
  return PROGRAMMES.find((p) => programmeValue(p) === value)?.area ?? "";
};

/** Step 1: pick a category (English or a study area). Step 2: pick the course in it. */
export function CoursePicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [category, setCategory] = useState(() => categoryOf(value));
  const [level, setLevel] = useState<Level | "">("");
  const count = (key: string) => (key === "english" ? ENGLISH_COURSES.length : PROGRAMMES.filter((p) => p.area === key).length);
  const area = AREAS.find((a) => a.key === category);

  const pickCategory = (key: string) => {
    setCategory(key === category ? "" : key);
    setLevel("");
  };

  const Option = ({ v, title, sub, price }: { v: string; title: string; sub: string; price: string }) => {
    const on = value === v;
    return (
      <button
        type="button"
        onClick={() => onChange(on ? "" : v)}
        aria-pressed={on}
        className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left ring-1 transition ${on ? "bg-brand/5 ring-2 ring-brand" : "bg-white ring-slate-200 hover:ring-brand/40"}`}
      >
        <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 ${on ? "border-brand bg-brand text-white" : "border-slate-300"}`}>
          {on && <Check className="h-3 w-3" strokeWidth={3} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-navy">{title}</span>
          <span className="block text-xs text-slate-500">{sub}</span>
        </span>
        <span className="shrink-0 text-xs font-bold text-slate-600">{price}</span>
      </button>
    );
  };

  const programmes = PROGRAMMES.filter((p) => p.area === category && (!level || p.level === level));

  return (
    <div className="space-y-3 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-black text-navy">Programme</p>
        {value ? (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-bold text-brand">
            <span className="truncate">{value}</span>
            <button type="button" aria-label="Clear programme" onClick={() => onChange("")} className="rounded-full hover:bg-brand/15">
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ) : (
          <span className="text-xs text-slate-500">Not chosen yet (optional)</span>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">1 · Category</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {AREAS.map((a) => {
            const on = a.key === category;
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => pickCategory(a.key)}
                aria-pressed={on}
                className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-bold ring-1 transition ${on ? "bg-navy text-white ring-navy" : "bg-white text-navy ring-slate-200 hover:ring-brand/40"}`}
              >
                <a.icon className="h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1 leading-tight">{a.name}</span>
                <span className={`shrink-0 rounded-full px-1.5 text-[11px] ${on ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>{count(a.key)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {area && (
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">2 · Course in {area.name}</p>
            {category !== "english" && (
              <div className="flex flex-wrap gap-1">
                {(["", ...LEVELS] as const).map((l) => {
                  const n = PROGRAMMES.filter((p) => p.area === category && (!l || p.level === l)).length;
                  if (l && !n) return null;
                  return (
                    <button
                      key={l || "all"}
                      type="button"
                      onClick={() => setLevel(l)}
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${level === l ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}
                    >
                      {l ? LEVEL_NAME[l] : "All"} · {n}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
            {category === "english"
              ? ENGLISH_PROVIDERS.map((provider) => (
                  <div key={provider.name} className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-500">{provider.name}</p>
                    {ENGLISH_COURSES.filter((c) => c.provider === provider.name).map((c) => (
                      <Option key={c.id} v={c.value} title={c.label} sub={provider.name} price={c.price} />
                    ))}
                  </div>
                ))
              : LEVELS.map((l) => {
                  const rows = programmes.filter((p) => p.level === l);
                  if (!rows.length) return null;
                  return (
                    <div key={l} className="space-y-1.5">
                      <p className={`text-xs font-bold ${LEVEL_STYLE[l].text}`}>{LEVEL_STYLE[l].label}</p>
                      {rows.map((p) => (
                        <Option key={p.id} v={programmeValue(p)} title={p.course} sub={`${p.school} · ${p.qualification} · ${p.duration}`} price={p.totalFee ?? ""} />
                      ))}
                    </div>
                  );
                })}
          </div>
        </div>
      )}
    </div>
  );
}
