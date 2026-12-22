"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { serverEmojis } from "@/lib/data";
import { isCorrectie } from "@/lib/domein/ai";
import { controleerInvoer, knip, leesInvoer, lengte, maakConceptInvoer, maxBericht, type ConceptInvoer } from "@/lib/domein/bericht";
import { KANAAL_KEUZES } from "@/lib/domein/templates";
import { lokaalNaarUtc } from "@/lib/domein/tijd";
import { metEmoji } from "@/lib/emoji-tekst";
import { db } from "@/lib/supabase/admin";

// Bericht of poll met Gemini: invullen → concept → aanpassen → versturen. Pas bij versturen gaat er iets naar Discord.

const PAD = "/berichten";
const nu = () => new Date().toISOString();

type ConceptRij = { id: string; status: string; ai_tekst: string | null; tekst: string | null; invoer: ConceptInvoer | null };

async function haalConcept(id: string): Promise<ConceptRij | null> {
  const { data } = await db().from("ai_concepten").select("id,status,ai_tekst,tekst,invoer").eq("id", id).eq("soort", "bericht").maybeSingle();
  return (data as ConceptRij | null) ?? null;
}

async function vraagBot(id: string, door: string) {
  try {
    await schrijf(db().from("bot_opdrachten").insert({ soort: "ai_concept", aangevraagd_door: door, payload: { concept_id: id } }));
  } catch (e) {
    // Zonder opdracht pakt de bot het nooit op: geef het concept terug aan staff.
    await db().from("ai_concepten").update({ status: "klaar", fout: "Gemini kon niet starten. Probeer het opnieuw.", bijgewerkt_op: nu() })
      .eq("id", id).eq("status", "schrijven");
    throw e;
  }
}

/** Laat Gemini een bericht of poll schrijven op basis van het ingevulde formulier. */
export async function maakBericht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    let ruw: unknown = null;
    try { ruw = JSON.parse(String(fd.get("opties") ?? "[]")); } catch { /* geen geldige lijst: leeg */ }
    const invoer = leesInvoer({ ...Object.fromEntries(fd), opties: ruw, stemmen: fd.get("stemmen") === "ja" });
    const probleem = controleerInvoer(invoer);
    if (probleem) return fout(probleem[1], probleem[0]);
    const klaar = maakConceptInvoer(invoer, await serverEmojis());
    if (klaar.opties_tekst.length > 1300) return fout("De stemopties nemen te veel ruimte in. Kies er minder.", "zoek-onderwerp");
    const rijen = await schrijf<{ id: string }[]>(db().from("ai_concepten").insert({
      soort: "bericht", wens: knip(invoer.wens, 300) || null, invoer: klaar, aangevraagd_door: door,
    }).select("id"));
    await vraagBot(rijen[0].id, door);
    await log(`AI-${invoer.stemmen ? "poll" : "bericht"} aangevraagd: ${invoer.titel || invoer.soort_event}`, door, "info", { actie: "ai.bericht" });
    return ok("Gemini schrijft je bericht. Het concept verschijnt binnen een halve minuut bij Concepten.");
  });
}

/** Zelfde gegevens, andere tekst: Gemini herschrijft de huidige versie. */
export async function herschrijfBericht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const aanpassing = knip(tekst(fd, "aanpassing"), 500);
    if (!aanpassing) return fout("Schrijf op wat er anders moet.", "aanpassing");
    const c = await haalConcept(tekst(fd, "id"));
    if (!c?.invoer) return fout("Dit concept bestaat niet meer.");
    // Wat staff al had aangepast maar nog niet bewaard, gaat mee: Gemini gaat uit van die versie.
    const huidig = await metEmoji(String(fd.get("tekst") ?? "").replace(/\r\n/g, "\n").trim());
    const maximum = maxBericht(c.invoer.stemmen);
    if (lengte(huidig) > maximum) return fout(`Je tekst is ${lengte(huidig)} tekens, maximaal ${maximum}. Maak hem eerst korter.`, "aanpassing");
    const rijen = await schrijf<{ id: string }[]>(db().from("ai_concepten").update({
      status: "schrijven", fout: null, ...(huidig ? { tekst: huidig } : {}), invoer: { ...c.invoer, aanpassing }, bijgewerkt_op: nu(),
    }).eq("id", c.id).eq("status", "klaar").select("id"));
    if (!rijen.length) return fout("Dit concept is al verstuurd of wordt nog geschreven.");
    await vraagBot(c.id, door);
    return ok("Gemini herschrijft het bericht.");
  });
}

/** Aanpassingen bewaren zonder te versturen, of (knop "versturen") in Discord laten plaatsen. */
export async function bewaarOfVerstuur(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const c = await haalConcept(tekst(fd, "id"));
    if (!c?.invoer) return fout("Dit concept bestaat niet meer.");
    const { stemmen, opties, titel, soort_event, wanneer } = c.invoer;
    const inhoud = await metEmoji(String(fd.get("tekst") ?? "").replace(/\r\n/g, "\n").trim());
    if (!inhoud) return fout("Het bericht is leeg.", "tekst");
    if (lengte(inhoud) > maxBericht(stemmen)) return fout(`Het bericht is ${lengte(inhoud)} tekens, maximaal ${maxBericht(stemmen)}.`, "tekst");
    const versturen = tekst(fd, "actie") === "versturen";
    const kanaal = tekst(fd, "kanaal");
    if (versturen && !(KANAAL_KEUZES as readonly string[]).includes(kanaal)) return fout("Kies een kanaal.", "kanaal");

    // Alleen vanaf 'klaar': een dubbelklik komt zo nooit twee keer in Discord.
    const rijen = await schrijf<{ id: string }[]>(db().from("ai_concepten").update({
      tekst: inhoud, fout: null, bijgewerkt_op: nu(), ...(versturen ? { status: "geplaatst", geplaatst_door: door } : {}),
    }).eq("id", c.id).eq("status", "klaar").select("id"));
    if (!rijen.length) return fout("Dit concept is al verstuurd of wordt nog geschreven.");
    if (!versturen) return ok("Bewaard. Er is nog niets verstuurd.");

    const naam = titel || soort_event;
    let berichtId: string | null = null;
    try {
      const bericht = await schrijf<{ id: string }>(db().from("verzonden_berichten").insert({
        titel: `${stemmen ? "Poll: " : ""}${naam}`.slice(0, 120), soort: stemmen ? "poll" : "bericht", kanaal, inhoud,
        reacties: stemmen ? opties.map((o) => o.emoji) : [], door,
        opties: stemmen ? opties.map((o) => ({ emoji: o.emoji, naam: o.naam, groep: o.groep, metric: o.metric ?? null })) : null,
        event_start: wanneer ? lokaalNaarUtc(wanneer).toISOString() : null,
      }).select("id").single());
      berichtId = bericht.id;
      await schrijf(db().from("bot_opdrachten").insert({ soort: "bericht_sturen", aangevraagd_door: door, payload: { bericht_id: bericht.id } }));
    } catch (e) {
      // Weg met het halve bericht, anders kan het naast een nieuwe poging ook nog in Discord komen.
      if (berichtId) await db().from("verzonden_berichten").delete().eq("id", berichtId).is("message_id", null);
      await db().from("ai_concepten").update({ status: "klaar", fout: "Versturen mislukte. Probeer het opnieuw.", bijgewerkt_op: nu() }).eq("id", c.id);
      throw e;
    }
    let geleerd = fd.get("leren") === "ja" && isCorrectie(c.ai_tekst, inhoud);
    if (geleerd) {
      // Het bericht is al onderweg: een mislukt voorbeeld mag dat niet als fout tonen.
      const { error } = await db().from("ai_voorbeelden").insert({
        soort: "aankondiging", event_type: c.invoer.event_type, 
        // Dit begin herkent de bot (LOS_BERICHT in ai_voorbeelden.py): alleen voorbeeld voor andere losse berichten.
        situatie: `${stemmen ? "poll" : "los bericht"}: ${soort_event}`, tekst: inhoud, bron: "correctie", door,
      });
      if (error) { console.error("AI-voorbeeld niet opgeslagen:", error.message); geleerd = false; }
    }
    await log(`Bericht klaargezet: ${naam} → #${kanaal}`, door, "info", { actie: "ai.bericht_versturen", details: { voorbeeld: geleerd } });
    return ok("Onderweg naar Discord.");
  });
}

/** Een bericht dat niet in Discord kwam (bot uit, geen kanaal) nog een keer in de wachtrij zetten. */
export async function verstuurOpnieuw(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    const { data } = await db().from("verzonden_berichten").select("titel,message_id").eq("id", id).maybeSingle();
    if (!data) return fout("Bericht niet gevonden.");
    if (data.message_id) return fout("Dit bericht staat al in Discord.");
    const { count, error } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .eq("soort", "bericht_sturen").in("status", ["wachtend", "bezig"]).contains("payload", { bericht_id: id });
    if (error) throw error;
    if (count) return fout("Dit bericht staat nog in de wachtrij. Kijk bij Bot > Status of de bot aan staat.");
    await schrijf(db().from("bot_opdrachten").insert({ soort: "bericht_sturen", aangevraagd_door: door, payload: { bericht_id: id } }));
    await log(`Bericht opnieuw klaargezet: ${data.titel}`, door);
    return ok("Onderweg naar Discord.");
  });
}

export async function gooiBerichtWeg(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async () => {
    await schrijf(db().from("ai_concepten").update({ status: "weggegooid", bijgewerkt_op: nu() })
      .eq("id", tekst(fd, "id")).eq("soort", "bericht").in("status", ["schrijven", "klaar"]));
    return ok("Concept weggegooid.");
  });
}
