import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && key);

export const supabase = createClient(url ?? "http://localhost", key ?? "missing-key");

/** The real error text from an Edge Function call (supabase-js only says "non-2xx status code"). */
export async function functionError(error: unknown, data?: { error?: string } | null): Promise<string | null> {
  if (data?.error) return data.error;
  if (!error) return null;
  const res = (error as { context?: Response }).context;
  if (res && typeof res.text === "function") {
    try {
      const body = await res.clone().text();
      try {
        const parsed = JSON.parse(body);
        if (parsed?.error) return `${parsed.error} (${res.status})`;
        if (parsed?.message) return `${parsed.message} (${res.status})`;
      } catch {
        /* not JSON */
      }
      return `${body.slice(0, 200) || "No details"} (${res.status})`;
    } catch {
      /* body already read */
    }
  }
  return error instanceof Error ? error.message : String(error);
}
