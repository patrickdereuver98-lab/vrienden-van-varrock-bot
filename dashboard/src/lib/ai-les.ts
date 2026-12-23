import "server-only";

import { schrijf } from "@/lib/actie-hulp";
import { isEigenaar } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";

/**
 * Les van staff bij het nakijken van een screenshot: wordt een voorbeeld voor de AI-herkenning.
 * Bewust alleen de woorden van staff: wat de AI uit een screenshot las, is tekst van een lid
 * en mag niet blijvend in elke volgende opdracht komen.
 * Mislukt het opslaan, dan blijft het besluit staan; de aanroeper meldt alleen dat de les niet is bewaard.
 */
export async function bewaarLes(soort: "bingo" | "drop_event", les: string, goed: boolean, door: string,
  eventType: string | null = null): Promise<"bewaard" | "geen" | "mislukt"> {
  const tekst = les.trim().slice(0, 1900);
  // Staff keurt wel, maar alleen de eigenaar leert de AI iets.
  if (!tekst || !(await isEigenaar())) return "geen";
  try {
    await schrijf(db().from("ai_voorbeelden").insert({
      soort, event_type: eventType, tekst, oordeel: goed ? "goed" : "fout", bron: "staff", door,
    }));
    return "bewaard";
  } catch (e) {
    console.error("Les voor de AI niet opgeslagen:", e instanceof Error ? e.message : e);
    return "mislukt";
  }
}

export const lesMelding = { bewaard: " De les is bewaard voor de AI.", geen: "", mislukt: " Let op: de les voor de AI kon niet worden bewaard." };
