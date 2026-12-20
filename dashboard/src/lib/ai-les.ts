import "server-only";

import { schrijf } from "@/lib/actie-hulp";
import { db } from "@/lib/supabase/admin";

/**
 * Les van staff bij het nakijken van een screenshot: wordt een voorbeeld voor de AI-herkenning.
 * `situatie` = wat de AI zelf dacht (uitleg), zodat Gemini ziet waar het misging.
 */
export async function bewaarLes(soort: "bingo" | "drop_event", les: string, goed: boolean, door: string,
  ai: unknown, eventType: string | null = null): Promise<boolean> {
  const tekst = les.trim().slice(0, 1900);
  if (!tekst) return false;
  const uitleg = ai && typeof ai === "object" && "uitleg" in ai && typeof ai.uitleg === "string" ? ai.uitleg : "";
  await schrijf(db().from("ai_voorbeelden").insert({
    soort, event_type: eventType, tekst, oordeel: goed ? "goed" : "fout", bron: "staff", door,
    situatie: uitleg ? `De AI dacht: ${uitleg}`.slice(0, 500) : null,
  }));
  return true;
}
