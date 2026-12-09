import { useEffect, useState } from "react";
import { ExternalLink, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { instagramEmbed, resourceText, type Resource } from "../lib/resources";

/** A resource inside the page: Instagram video (no account needed) or an article, with Close and "Open in a new tab". */
export function ResourceViewer({ r, onClose }: { r: Resource; onClose: () => void }) {
  const { t, lang } = useI18n();
  const [loaded, setLoaded] = useState(false);
  const video = !!r.instagram && !!instagramEmbed(r.instagram);
  const src = video ? instagramEmbed(r.instagram!)! : r.url!;
  const external = r.url ?? r.instagram;
  const title = resourceText(r.title, lang);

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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-navy/70 p-2 backdrop-blur-sm sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div
        className={`flex max-h-[96vh] w-full flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ${video ? "max-w-md" : "h-[96vh] max-w-4xl"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-black leading-snug text-navy">{title}</h2>
            {video && <p className="mt-1 text-xs text-slate-500">{resourceText(r.description, lang)}</p>}
            {external && (
              <a href={external} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline">
                <ExternalLink className="h-3.5 w-3.5" /> {t("res.newTab")}
              </a>
            )}
          </div>
          <button type="button" onClick={onClose} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-3 py-1.5 text-sm font-bold text-navy hover:bg-slate-200">
            <X className="h-4 w-4" /> {t("res.close")}
          </button>
        </div>
        <div className="relative min-h-0 flex-1 bg-slate-50">
          {!loaded && <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">…</div>}
          <iframe
            src={src}
            title={title}
            onLoad={() => setLoaded(true)}
            className={`relative block w-full border-0 bg-white ${video ? "h-[680px] max-h-[75vh]" : "h-full"}`}
            allow="autoplay; encrypted-media; picture-in-picture; clipboard-write"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
}
