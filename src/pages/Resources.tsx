import { useState } from "react";
import { BookOpen, FileText, Info, Library, Play, PlayCircle, Search } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { RESOURCES, resourceText, searchResources, type Resource, type ResourceText, type ResourceType } from "../lib/resources";
import { ResourceViewer } from "../components/ResourceViewer";
import { Card } from "../components/ui";

// Candidate dashboard → Resources: videos, guides, articles and useful info, shown as cards (data: src/lib/resources.ts).

const TYPE_ICON = { video: PlayCircle, guide: BookOpen, article: FileText, info: Info } as const;

export function ResourcesPage() {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<ResourceType | "all">("all");
  const [open, setOpen] = useState<Resource | null>(null);
  const [q, setQ] = useState("");
  const tx = (x: ResourceText) => resourceText(x, lang);
  const types = (["video", "guide", "article", "info"] as const).filter((k) => RESOURCES.some((r) => r.type === k));
  const shown = searchResources(q).filter((r) => filter === "all" || r.type === filter);

  const openResource = (r: Resource) => {
    if (r.instagram || r.url) setOpen(r);
  };

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-start gap-4 px-5 py-6 sm:px-7">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand/10 text-brand">
            <Library className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-xl font-black sm:text-2xl">{t("res.title")}</h1>
            <p className="mt-1 text-sm text-slate-600">{t("res.sub")}</p>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("res.search")} className="w-full rounded-full border border-slate-200 bg-white py-2.5 pl-10 pr-4 text-sm outline-none focus:border-brand" />
        </label>
      {types.length > 1 && (
        <div className="flex flex-wrap gap-1.5">
          {(["all", ...types] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${filter === k ? "bg-brand text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-brand/40"}`}
            >
              {t(`res.type.${k}`)}
            </button>
          ))}
        </div>
      )}
      </div>

      {shown.length === 0 && <p className="py-8 text-center text-sm text-slate-500">{t("res.none")}</p>}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {shown.map((r) => {
          const Icon = TYPE_ICON[r.type];
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => openResource(r)}
              className="group flex flex-col overflow-hidden rounded-3xl bg-white text-left shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md hover:ring-brand/40"
            >
              <span className="relative block aspect-[4/3] overflow-hidden bg-slate-100">
                {r.cover ? (
                  <img src={r.cover} alt="" loading="lazy" className={`h-full w-full object-cover transition ${r.type === "video" ? "object-[50%_35%]" : ""} duration-300 group-hover:scale-105`} />
                ) : (
                  <span className="grid h-full place-items-center text-brand/40"><Icon className="h-12 w-12" /></span>
                )}
                {r.type === "video" && (
                  <span
                    className="absolute left-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-brand text-white shadow-lg ring-4 ring-white/90 transition group-hover:scale-110"
                    style={{ top: r.playAt ?? "50%" }}
                  >
                    <Play className="ml-0.5 h-6 w-6 fill-current" />
                  </span>
                )}
                <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-black uppercase tracking-wide text-brand shadow-sm">
                  <Icon className="h-3.5 w-3.5" /> {t(`res.type.${r.type}`)}
                </span>
              </span>
              <span className="flex flex-1 flex-col gap-1.5 p-4">
                {r.date && <span className="text-xs text-slate-400">{new Date(r.date).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" })}</span>}
                <span className="font-black leading-snug text-navy">{tx(r.title)}</span>
                <span className="line-clamp-3 text-sm text-slate-600">{tx(r.description)}</span>
                <span className="mt-auto pt-2 text-sm font-bold text-brand group-hover:underline">{t(r.type === "video" ? "res.watch" : "res.open")} →</span>
              </span>
            </button>
          );
        })}
      </div>

      {open && <ResourceViewer r={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
