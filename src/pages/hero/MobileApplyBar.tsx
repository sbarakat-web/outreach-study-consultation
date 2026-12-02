import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";

/**
 * Compact, safe-area-aware CTA for native-scrolling phone and tablet layouts.
 * Hidden on the first screen (the Dream scene has its own button) and while the final Apply
 * scene is on screen (it has "Start your free consultation"), so it never doubles up.
 */
export function MobileApplyBar() {
  const [pastHero, setPastHero] = useState(false);
  const [atApply, setAtApply] = useState(false);

  useEffect(() => {
    const onScroll = () => setPastHero(window.scrollY > window.innerHeight * 0.6);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const apply = document.getElementById("apply");
    const io = apply ? new IntersectionObserver(([e]) => setAtApply(e.isIntersecting), { threshold: 0.25 }) : null;
    if (apply && io) io.observe(apply);
    return () => {
      window.removeEventListener("scroll", onScroll);
      io?.disconnect();
    };
  }, []);

  const visible = pastHero && !atApply;
  return (
    <aside
      className={`mobile-apply-bar fixed inset-x-0 bottom-0 z-50 px-[max(1rem,env(safe-area-inset-left))] pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 transition-all duration-300 lg:hidden ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-full opacity-0"
      }`}
      aria-hidden={!visible}
    >
      <a
        href="/#apply"
        tabIndex={visible ? 0 : -1}
        className="mx-auto flex min-h-12 max-w-md items-center justify-center gap-2 rounded-full bg-brand px-6 text-base font-extrabold text-white shadow-[0_10px_35px_rgba(20,18,58,.35)] transition active:scale-[.98]"
      >
        Apply Now
        <ArrowRight aria-hidden className="h-5 w-5 rtl:rotate-180" />
      </a>
    </aside>
  );
}
