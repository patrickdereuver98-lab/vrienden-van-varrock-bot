"use server";

import { log, schrijf } from "@/lib/actie-hulp";
import { vereisBeheerder } from "@/lib/auth";
import { serverEmojis } from "@/lib/data";
import { controleerInvoer, knip, leesInvoer, maakConceptInvoer, MAX_CONCEPT } from "@/lib/domein/bericht";
import type { VeldVraag } from "@/lib/domein/veldtekst";
import { db } from "@/lib/supabase/admin";

// "Laat Gemini schrijven" bij een tekstveld. De bot schrijft via een gewoon concept; de tekst komt
// terug in het veld en er gaat niets naar Discord.

const nu = () => new Date().toISOString();

export async function vraagVeldtekst(vraag: VeldVraag): Promise<{ id: string } | { fout: string }> {
  const door = await vereisBeheerder();
  try {
    const invoer = leesInvoer({ ...vraag, opties: vraag.onderwerp ? [{ naam: vraag.onderwerp }] : [] });
    const probleem = controleerInvoer(invoer);
    if (probleem) return { fout: probleem[1] };
    const klaar = maakConceptInvoer(invoer, await serverEmojis());
    const feiten = [klaar.feiten, ...(vraag.feiten ?? []).slice(0, 10).map((f) => `- ${knip(f, 1500)}`)].join("\n");
    const huidig = knip((vraag.huidig ?? "").trim(), MAX_CONCEPT);
    const aanpassing = huidig && invoer.wens ? knip(invoer.wens, 500) : undefined;
    const rij = await schrijf<{ id: string }>(db().from("ai_concepten").insert({
      soort: "bericht", wens: knip(invoer.wens, 300) || null, tekst: huidig || null, aangevraagd_door: door,
      invoer: { ...klaar, feiten, aanpassing, voor_veld: true, behoud: (vraag.behoud ?? []).filter((p) => /^\{\w+\}$/.test(p)),
        toegestaan: (vraag.toegestaan ?? []).filter((p) => /^\{\w+\}$/.test(p)) },
    }).select("id").single());
    try {
      await schrijf(db().from("bot_opdrachten").insert({ soort: "ai_concept", aangevraagd_door: door, payload: { concept_id: rij.id } }));
    } catch (e) {
      await gooiWeg(rij.id);
      throw e;
    }
    await log(`Tekst aan Gemini gevraagd: ${invoer.titel || invoer.soort_event}`, door, "info", { actie: "ai.veldtekst" });
    return { id: rij.id };
  } catch (e) {
    console.error("Tekst vragen mislukt:", e);
    return { fout: "Gemini kon niet starten. Probeer het opnieuw of typ de tekst zelf." };
  }
}

async function gooiWeg(id: string) {
  await db().from("ai_concepten").update({ status: "weggegooid", bijgewerkt_op: nu() })
    .eq("id", id).eq("soort", "bericht").eq("invoer->>voor_veld", "true");
}

/** null = Gemini is nog bezig. `opgeven` ruimt het concept op als het te lang duurt. */
export async function haalVeldtekst(id: string, opgeven = false): Promise<{ tekst: string; melding: string | null; ai?: boolean } | null> {
  await vereisBeheerder();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { tekst: "", melding: "Deze aanvraag bestaat niet meer." };
  const { data, error } = await db().from("ai_concepten").select("status,tekst,ai_tekst,fout")
    .eq("id", id).eq("soort", "bericht").eq("invoer->>voor_veld", "true").maybeSingle();
  if (error && !opgeven) return null; // even niet bereikbaar: straks opnieuw kijken
  const c = data as { status: string; tekst: string | null; ai_tekst: string | null; fout: string | null } | null;
  if (c?.status === "schrijven" && !opgeven) return null;
  await gooiWeg(id);
  if (!c || c.status === "schrijven") return { tekst: "", melding: "Gemini reageert niet. Kijk bij Bot > Status of de bot aan staat." };
  return { tekst: c.tekst ?? "", melding: c.fout, ai: !c.fout && !!c.ai_tekst };
}
