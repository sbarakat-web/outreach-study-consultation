import type { Chapter } from "./chapters";
import { useJourneyState } from "./JourneyController";

/**
 * Journey progress: vertical rail with labels on tablet/desktop, compact bar + chapter name on phones.
 * Reads the shared GSAP journey controller, so pinned scenes and the visible chapter stay aligned.
 */
export function JourneyProgress({ chapters }: { chapters: Chapter[] }) {
  const { active } = useJourneyState();

  const pct = chapters.length > 1 ? (active / (chapters.length - 1)) * 100 : 0;

  return (
    <>
      {/* Tablet / desktop: right-hand rail. */}
      <nav aria-label="Journey" className="fixed end-4 top-1/2 z-40 hidden -translate-y-1/2 lg:block lg:end-8">
        <div className="relative">
          <div className="absolute end-[7px] top-2 bottom-2 w-px bg-white/20" />
          <div className="absolute end-[7px] top-2 w-px bg-white transition-all duration-500" style={{ height: `calc(${pct}% - ${pct / 100}rem)` }} />
          <ol className="relative space-y-5">
            {chapters.map((c, i) => (
              <li key={c.id}>
                <a href={`#${c.id}`} className="group flex items-center justify-end gap-3" aria-current={i === active ? "step" : undefined}>
                  <span
                    className={`hidden text-xs font-bold uppercase tracking-[0.2em] transition xl:inline ${
                      i === active ? "text-white" : "text-white/0 group-hover:text-white/70"
                    }`}
                  >
                    {c.label}
                  </span>
                  <span
                    className={`h-[15px] w-[15px] rounded-full border-2 transition ${
                      i === active ? "border-white bg-brand" : i < active ? "border-white bg-white" : "border-white/40 bg-navy/40"
                    }`}
                  />
                </a>
              </li>
            ))}
          </ol>
        </div>
      </nav>

      {/* Phone/tablet: thin progress line on the header's bottom edge (each scene shows its own "0X / 07"). */}
      <nav aria-label="Journey progress" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4rem)] z-50 sm:top-[calc(env(safe-area-inset-top)+5rem)] lg:hidden">
        <div className="h-0.5 bg-white/10">
          <div className="h-full bg-white transition-all duration-500" style={{ width: `${((active + 1) / chapters.length) * 100}%` }} />
        </div>
        <span className="sr-only">
          Chapter {active + 1} of {chapters.length}: {chapters[active]?.label}
        </span>
      </nav>
    </>
  );
}
