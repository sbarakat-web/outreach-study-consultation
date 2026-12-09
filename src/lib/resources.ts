import type { Lang } from "./i18n";

// Candidate dashboard resources: the Resources page, its sidebar count and "Discover more" in the support chat.
// To add one, add an item below (newest first). English text is required; other languages are optional.
// Articles come from https://outreachrecruitment.net/news-updates?category=study-in-malta.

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
  {
    id: "malta-student-visa-latin-american-students",
    type: "article",
    date: "2026-12-07",
    title: { en: "Malta Student Visa for Latin American Students: Steps and Documents" },
    description: { en: "Malta student visa for latin american students: A practical guide for Latin American students who want to study English in Malta. It covers the…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/2f6822ae-3fd4-4700-86ec-e3fbca9a64a7.webp",
    url: "https://outreachrecruitment.net/malta-student-visa-latin-american-students/",
  },
  {
    id: "part-time-mba-malta",
    type: "article",
    date: "2026-12-07",
    title: { en: "Part‑Time MBA in Malta: Options for Working Professionals" },
    description: { en: "Part time mba malta: Malta offers a range of part‑time MBA programmes designed for professionals who want to balance work and study. These courses are…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/6956e7c7-4ae8-4a16-8f4e-d216e440bd7a.webp",
    url: "https://outreachrecruitment.net/part-time-mba-malta/",
  },
  {
    id: "mba-in-malta-programmes-and-admission-for-european-students",
    type: "article",
    date: "2026-12-04",
    title: { en: "MBA in Malta: Programmes and Admission for European Students" },
    description: { en: "Mba in malta: Malta offers MBA programmes in English, tailored for EU/EEA professionals who want to boost their business skills while living in a…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/78d15807-e0ce-494e-8cc7-e4ed2766b4da.png",
    url: "https://outreachrecruitment.net/mba-in-malta-programmes-and-admission-for-european-students/",
  },
  {
    id: "study-in-malta-for-indian-students",
    type: "article",
    date: "2026-12-04",
    title: { en: "Study in Malta for Indian Students: Programmes, Costs and Requirements" },
    description: { en: "Study in malta for indian students: Studying in Malta offers Indian students a vibrant blend of European culture, high‑quality education, and a…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/cd252fa5-62c9-4133-9a48-be6f42c91e5d.png",
    url: "https://outreachrecruitment.net/study-in-malta-for-indian-students/",
  },
  {
    id: "study-in-malta-king-mba-story",
    type: "article",
    date: "2026-12-04",
    title: { en: "Study in Malta at 51: King's MBA Story from India" },
    description: { en: "Meet King, 51, from India, who chose to study in Malta for an MBA in Entrepreneurship. Why Malta, what you can study and how to start your own application." },
    cover: "/images/study-in-malta-king-mba-story/study-in-malta-king-mba-india.jpg",
    url: "https://outreachrecruitment.net/study-in-malta-king-mba-story/",
  },
  {
    id: "study-english-in-malta-from-latin-america",
    type: "article",
    date: "2026-12-01",
    title: { en: "Study English in Malta from Latin America: A Practical Guide" },
    description: { en: "Study english in malta from latin america: If you’re a student from Colombia, Mexico, Brazil, Peru, Argentina or the wider Latin American region, Malta…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/ebe542da-ba3f-4899-8d33-2f6f4d2e445d.png",
    url: "https://outreachrecruitment.net/study-english-in-malta-from-latin-america/",
  },
  {
    id: "is-malta-a-good-country-for-international-students",
    type: "article",
    date: "2026-11-27",
    title: { en: "Is Malta A Good Country For International Students" },
    description: { en: "Is malta a good country for international students: Short answer: Yes, Malta is a good country for international students. It combines a high‑quality,…" },
    cover: "https://atcitaqyraeqngcsaeun.supabase.co/storage/v1/object/public/seo-content/articles/0957b8d6-a880-4907-bd40-e826b2fd41b9.jpg",
    url: "https://outreachrecruitment.net/is-malta-a-good-country-for-international-students/",
  },
  {
    id: "study-in-malta-platform-step-by-step-guidance",
    type: "article",
    date: "2026-11-16",
    title: { en: "Study in Malta Step by Step: Your Free Personal Guidance Platform" },
    description: { en: "Plan your studies in Malta with Outreach's free platform: compare courses and fees, book a free 20-minute call, upload documents and get visa guidance." },
    cover: "/assets/blog-featured/study-in-malta-platform-step-by-step-guidance.webp",
    url: "https://outreachrecruitment.net/study-in-malta-platform-step-by-step-guidance/",
  },
  {
    id: "your-official-study-parent-in-malta",
    type: "article",
    date: "2026-11-16",
    title: { en: "Your Official Study Parent in Malta" },
    description: { en: "Outreach Recruitment now helps international students find and secure the right study programme in Malta, with partners like GBS, EIE and LSC Malta." },
    cover: "/assets/blog-featured/your-official-study-parent-in-malta.webp",
    url: "https://outreachrecruitment.net/your-official-study-parent-in-malta/",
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
