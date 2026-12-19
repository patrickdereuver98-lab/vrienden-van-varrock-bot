import { createClient } from "@supabase/supabase-js";

import { foutRegel, magLoggen } from "@/lib/domein/logboek";

// Geen `import "server-only"`: dit bestand draait vanuit instrumentation.ts, waar die guard niet
// werkt. Het wordt alleen dynamisch geladen in de Node.js-runtime en nooit door clientcode.
// Iedereen (ook zonder login) kan een serverfout veroorzaken: daarom hier een rem.
const recent = new Map<string, number>();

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
  const regel = foutRegel(pad, err);
  if (!magLoggen(recent, regel, Date.now())) return;
  try {
    const db = createClient(url, sleutel, { auth: { persistSession: false, autoRefreshToken: false } });
    await db.from("bot_log").insert({
      bericht: regel, niveau: "fout", bron: "dashboard", actie: "fout", door: null,
      details: digest ? { digest } : null,
    });
  } catch (e) {
    console.error("Fout niet in het logboek gezet:", e);
  }
}
