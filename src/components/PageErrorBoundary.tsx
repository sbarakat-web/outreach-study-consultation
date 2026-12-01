import { Component, type ReactNode } from "react";

const RELOAD_KEY = "chunk_reload_at";

/**
 * Shows what went wrong instead of a blank page. A failed page download after a new deploy
 * ("Failed to fetch dynamically imported module") reloads the page once automatically.
 */
export class PageErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(error);
    if (/dynamically imported module|Importing a module script failed|Loading chunk/i.test(error.message)) {
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
        if (Date.now() - last > 30_000) {
          sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // storage unavailable
      }
    }
  }

  componentDidUpdate(prev: { resetKey?: string }) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-red-200">
        <p className="font-black text-navy">This page couldn't open.</p>
        <p className="mt-1 break-words font-mono text-xs text-red-700">{this.state.error.message}</p>
        <button onClick={() => window.location.reload()} className="mt-4 rounded-full bg-navy px-4 py-2 text-sm font-bold text-white">
          Reload the page
        </button>
      </div>
    );
  }
}
