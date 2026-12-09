import type { Lang } from "./i18n";

// Candidate dashboard resources: the Resources page, its sidebar count and "Discover more" in the support chat.
// To add one, add an item below (newest first). English text is required; other languages are optional.
// Articles (type "article" + url) open inside a reader pop-up.

export type ResourceType = "video" | "guide" | "article" | "info";
export type ResourceText = { en: string } & Partial<Record<Exclude<Lang, "en">, string>>;

export interface Resource {
  id: string;
  type: ResourceType;
  title: ResourceText;
  description: ResourceText;
  /** Publication date (YYYY-MM-DD), shown on articles. */
  date?: string;
  /** Card image. */
  cover?: string;
  /** Where the play button sits on a video cover, from the top (default 50%). */
  playAt?: string;
  /** Instagram post or reel: played inside the page, no Instagram account needed. */
  instagram?: string;
  /** Article or page: read inside the page (pop-up), or in a new tab. */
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

export const resourceText = (x: ResourceText, lang: Lang) => x[lang as Exclude<Lang, "en">] ?? x.en;

/** "https://www.instagram.com/p/ID/…" or "/reel/ID" → the public embed page (works without signing in). */
export function instagramEmbed(url: string) {
  const m = url.match(/instagram\.com\/(?:[^/]+\/)?(p|reel|tv)\/([\w-]+)/);
  return m ? `https://www.instagram.com/${m[1]}/${m[2]}/embed/captioned/` : null;
}

/** Resources matching every word typed (title and description, in any language). */
export function searchResources(query: string) {
  const words = query.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/\s+/).filter(Boolean);
  if (!words.length) return RESOURCES;
  const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return RESOURCES.filter((r) => {
    const hay = plain([...Object.values(r.title), ...Object.values(r.description), r.type].join(" "));
    return words.every((w) => hay.includes(w));
  });
}
