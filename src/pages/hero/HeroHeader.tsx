import { Link } from "react-router-dom";

/** Minimal header over the scenes: transparent on desktop, frosted navy on phones/tablets so scrolling text never collides with it. */
export function HeroHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-navy/75 pt-[env(safe-area-inset-top)] shadow-[0_1px_0_rgba(255,255,255,.08)] backdrop-blur-md lg:bg-transparent lg:bg-gradient-to-b lg:from-navy/70 lg:to-transparent lg:shadow-none lg:backdrop-blur-none">
      <div className="hero-container flex h-16 items-center justify-between sm:h-20">
        <Link to="/" aria-label="Outreach — home" className="inline-flex min-h-11 shrink-0 items-center">
          <img src="/logo.png" alt="Outreach — Study in Malta" width={1102} height={180} className="h-7 w-auto brightness-0 invert sm:h-9" />
        </Link>
        <a
          href="/#apply"
          className="inline-flex min-h-11 items-center rounded-full bg-white px-4 text-sm font-bold text-navy transition hover:bg-white/90 sm:px-5"
        >
          Free consultation
        </a>
      </div>
    </header>
  );
}
