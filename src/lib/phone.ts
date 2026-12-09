// Phone search that finds the same number however it was written: with or without +/00 and the country code,
// with a national leading 0, with spaces, dashes or brackets.

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

/** Does the stored number match what was typed? Needs at least 4 digits typed. */
export function phoneMatches(stored: string | null | undefined, typed: string) {
  const s = digits(stored);
  const raw = digits(typed);
  if (!s || raw.length < 4) return false;
  const q = raw.replace(/^0+/, ""); // "0612…" (national) or "00212…" (international prefix)
  if (q.length >= 4 && s.includes(q)) return true;
  if (s.includes(raw)) return true;
  // Full numbers in different formats ("+212 612…" vs "0612…"): the last 8 digits are the subscriber number.
  if (q.length >= 8 && s.length >= 8) return s.endsWith(q.slice(-8)) || q.endsWith(s.replace(/^0+/, "").slice(-8));
  return false;
}
