import { createClient } from "@supabase/supabase-js";

import { foutRegel } from "@/lib/domein/logboek";

/**
 * Schrijft een serverfout in het logboek. Draait vanuit instrumentation.ts (buiten een request
 * om), dus met een eigen client en zonder ooit zelf te gooien.
 */
export async function meldServerFout(err: unknown, pad: string): Promise<void> {
  const url = process.env.SUPABASE_URL;
  const sleutel = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !sleutel) return;
  // Next.js gebruikt fouten ook voor redirect() en notFound(); dat zijn geen echte fouten.
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : "";
  if (/^(NEXT_REDIRECT|NEXT_HTTP_ERROR_FALLBACK|NEXT_NOT_FOUND|DYNAMIC_SERVER_USAGE)/.test(digest)) return;
  try {
    const db = createClient(url, sleutel, { auth: { persistSession: false, autoRefreshToken: false } });
    await db.from("bot_log").insert({
      bericht: foutRegel(pad, err), niveau: "fout", bron: "dashboard", actie: "fout", door: null,
      details: digest ? { digest } : null,
    });
  } catch (e) {
    console.error("Fout niet in het logboek gezet:", e);
  }
}
