import { useEffect, useState } from "react";
import { BookOpen, FileText, Info, Library, Play, PlayCircle, X } from "lucide-react";
import { useI18n, type Lang } from "../lib/i18n";
import { Card } from "../components/ui";

// Candidate dashboard → Resources: videos, guides, articles and useful info, shown as cards.
// To add one, add an item to RESOURCES (newest first). Text in English is required; other languages are optional.

type ResourceType = "video" | "guide" | "article" | "info";
type Text = { en: string } & Partial<Record<Exclude<Lang, "en">, string>>;

interface Resource {
  id: string;
  type: ResourceType;
  title: Text;
  description: Text;
  /** Card image (portrait 3:4 works best). */
  cover?: string;
  /** Where the play button sits on the cover, from the top (default 50%). */
  playAt?: string;
  /** Instagram post or reel: opened inside the page, no Instagram account needed. */
  instagram?: string;
  /** Anything else: opened in a new tab. */
  url?: string;
}

export const RESOURCES: Resource[] = [
  {
    id: "gbs-malta-video",
    type: "video",
    title: {
      en: "Your future starts in Malta — study at GBS Malta",
      fr: "Votre avenir commence à Malte — étudier à GBS Malta",
      es: "Tu futuro empieza en Malta — estudia en GBS Malta",
      ar: "مستقبلك يبدأ في مالطا — ادرس في GBS Malta",
    },
    description: {
      en: "Affordable tuition fees, up to 70% back through the Get Qualified tax credit, and the right to work up to 20 hours a week. A short look at what GBS Malta offers.",
      fr: "Des frais de scolarité abordables, jusqu'à 70 % remboursés grâce au crédit d'impôt Get Qualified, et le droit de travailler jusqu'à 20 heures par semaine. Un aperçu rapide de ce que propose GBS Malta.",
      es: "Matrícula asequible, hasta un 70 % de vuelta con el crédito fiscal Get Qualified y la posibilidad de trabajar hasta 20 horas por semana. Un vistazo rápido a lo que ofrece GBS Malta.",
      ar: "رسوم دراسية مناسبة، واسترداد حتى 70٪ عبر الإعفاء الضريبي Get Qualified، وإمكانية العمل حتى 20 ساعة أسبوعيًا. نظرة سريعة على ما تقدمه GBS Malta.",
    },
    cover: "/resources/gbs-malta-video.jpg",
    playAt: "46%",
    instagram: "https://www.instagram.com/p/DguNQyThpgL/",
  },
];

const TYPE_ICON = { video: PlayCircle, guide: BookOpen, article: FileText, info: Info } as const;

/** "https://www.instagram.com/p/ID/…" or "/reel/ID" → the public embed page (works without signing in). */
const instagramEmbed = (url: string) => {
  const m = url.match(/instagram\.com\/(?:[^/]+\/)?(p|reel|tv)\/([\w-]+)/);
  return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/captioned/` : null;
};

export function ResourcesPage() {
  const { t, lang } = useI18n();
  const [filter, setFilter] = useState<ResourceType | "all">("all");
  const [open, setOpen] = useState<Resource | null>(null);
  const tx = (x: Text) => x[lang as Exclude<Lang, "en">] ?? x.en;
  const types = (["video", "guide", "article", "info"] as const).filter((k) => RESOURCES.some((r) => r.type === k));
  const shown = RESOURCES.filter((r) => filter === "all" || r.type === filter);

  const openResource = (r: Resource) => {
    if (r.instagram && instagramEmbed(r.instagram)) return setOpen(r);
    const href = r.url ?? r.instagram;
    if (href) window.open(href, "_blank", "noopener");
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
                  <img src={r.cover} alt="" loading="lazy" className="h-full w-full object-cover object-[50%_35%] transition duration-300 group-hover:scale-105" />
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
                <span className="font-black leading-snug text-navy">{tx(r.title)}</span>
                <span className="line-clamp-3 text-sm text-slate-600">{tx(r.description)}</span>
                <span className="mt-auto pt-2 text-sm font-bold text-brand group-hover:underline">{t(r.type === "video" ? "res.watch" : "res.open")} →</span>
              </span>
            </button>
          );
        })}
      </div>

      {open?.instagram && <InstagramViewer r={open} title={tx(open.title)} description={tx(open.description)} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** The post inside the page (Instagram's public embed: no account or sign-in needed). */
function InstagramViewer({ r, title, description, onClose }: { r: Resource; title: string; description: string; onClose: () => void }) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy/70 p-3 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[95vh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-black leading-snug text-navy">{title}</h2>
            <p className="mt-1 text-xs text-slate-500">{description}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("res.close")} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-slate-50">
          <iframe
            src={instagramEmbed(r.instagram!)!}
            title={title}
            className="mx-auto block h-[680px] max-h-[75vh] w-full border-0 bg-white"
            allow="autoplay; encrypted-media; picture-in-picture; clipboard-write"
            allowFullScreen
            loading="lazy"
          />
        </div>
      </div>
    </div>
  );
}
