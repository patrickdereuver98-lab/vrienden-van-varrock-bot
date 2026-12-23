"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { isCorrectie } from "@/lib/domein/ai";
import { berichtTitel, lengte, maxBericht } from "@/lib/domein/bericht";
import {
  bouwStemBericht, controleerOpties, MAX_STEMBERICHT, normaliseerEmoji, type StemOptie,
} from "@/lib/domein/stemevent";
import { KANAAL_KEUZES } from "@/lib/domein/templates";
import { datumTekst, lokaalNaarUtc } from "@/lib/domein/tijd";
import { serverEmojis } from "@/lib/data";
import { metEmoji } from "@/lib/emoji-tekst";
import { isEigenaar } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";

/** Stemevents staan onder Events, hun berichten ook onder Berichten > Geplaatst: beide verversen. */
const STEM_PAD = "*";

async function netGeplaatst(kanaal: string, inhoud: string): Promise<boolean> {
  const { count } = await db().from("verzonden_berichten").select("id", { count: "exact", head: true })
    .eq("kanaal", kanaal).eq("inhoud", inhoud).gte("created_at", new Date(Date.now() - 2 * 60_000).toISOString());
  return !!count;
}
const AL_GEPLAATST = "Precies dit bericht is net al geplaatst. Kijk bij Berichten > Geplaatst.";

async function zetOpdracht(soort: "bericht_sturen" | "stemmen_tellen" | "stem_uitslag", berichtId: string, door: string) {
  await schrijf(db().from("bot_opdrachten").insert({ soort, aangevraagd_door: door, payload: { bericht_id: berichtId } }));
}

export async function telStemmen(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const id = tekst(fd, "id");
    const { count } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .eq("soort", "stemmen_tellen").in("status", ["wachtend", "bezig"]).contains("payload", { bericht_id: id });
    if (count) return fout("Het tellen staat al in de wachtrij.");
    await zetOpdracht("stemmen_tellen", id, door);
    return ok("De bot telt de stemmen binnen 30 seconden. Ververs daarna de pagina.");
  });
}

// ------------------------------------------------------------------ stemevents

/** Gekozen opties uit het formulier (JSON), opgeschoond. */
function leesOpties(fd: FormData, emojis: string[]): StemOptie[] {
  let ruw: unknown;
  try {
    ruw = JSON.parse(String(fd.get("opties") ?? "[]"));
  } catch {
    return [];
  }
  if (!Array.isArray(ruw)) return [];
  return ruw.filter((o): o is Record<string, unknown> => !!o && typeof o === "object").map((o) => ({
    id: typeof o.id === "string" ? o.id : undefined,
    groep: String(o.groep ?? "").trim().slice(0, 60) || "Opties",
    naam: String(o.naam ?? "").trim().slice(0, 80),
    emoji: normaliseerEmoji(String(o.emoji ?? ""), emojis),
    metric: typeof o.metric === "string" && o.metric ? o.metric : null,
  }));
}

/** Nieuwe opties in de lijst zetten en aangepaste bijwerken, zodat ze de volgende keer klaarstaan. */
async function bewaarOpties(opties: StemOptie[]) {
  const { data } = await db().from("stem_opties").select("id,groep,naam,emoji,metric");
  const bestaand = (data ?? []) as StemOptie[];
  for (const o of opties) {
    const zelfde = bestaand.find((b) => b.id === o.id) ?? bestaand.find((b) => b.groep === o.groep && b.naam === o.naam);
    const rij = { groep: o.groep, naam: o.naam, emoji: o.emoji, metric: o.metric ?? null };
    if (!zelfde) {
      await db().from("stem_opties").insert({ ...rij, volgorde: 1000 });
    } else if (zelfde.groep !== o.groep || zelfde.naam !== o.naam || zelfde.emoji !== o.emoji) {
      await db().from("stem_opties").update(rij).eq("id", zelfde.id!);
    }
  }
}

export async function verstuurStemEvent(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const emojis = await serverEmojis();
    const opties = leesOpties(fd, emojis);
    const probleem = controleerOpties(opties);
    if (probleem) return fout(probleem, "zoek-optie");
    const kanaal = tekst(fd, "kanaal");
    if (!(KANAAL_KEUZES as readonly string[]).includes(kanaal)) return fout("Kies een kanaal.", "kanaal");
    const wanneer = tekst(fd, "wanneer");
    if (wanneer && !datumTekst(wanneer)) return fout("Deze datum klopt niet.", "wanneer");
    const inhoud = await metEmoji(bouwStemBericht({
      aanhef: tekst(fd, "aanhef"), intro: tekst(fd, "intro"), wanneer, world: tekst(fd, "world"),
      locatie: tekst(fd, "locatie"), extra: tekst(fd, "extra"), slot: tekst(fd, "slot"), opties,
    }));
    if (inhoud.length > MAX_STEMBERICHT) {
      return fout(`Het bericht wordt ${inhoud.length} tekens. Houd het onder ${MAX_STEMBERICHT}, dan past de uitslag er later nog onder.`);
    }
    if (await netGeplaatst(kanaal, inhoud)) return fout(AL_GEPLAATST);
    if (fd.get("bewaren")) await bewaarOpties(opties);
    const { data, error } = await db().from("verzonden_berichten").insert({
      titel: `Stemevent: ${opties.map((o) => o.naam).join(", ")}`.slice(0, 120), soort: "poll", kanaal, inhoud,
      reacties: opties.map((o) => o.emoji), door,
      opties: opties.map((o) => ({ emoji: o.emoji, naam: o.naam, groep: o.groep, metric: o.metric ?? null })),
      event_start: wanneer ? lokaalNaarUtc(wanneer).toISOString() : null,
    }).select("id").single();
    if (error || !data?.id) return fout("Opslaan mislukt. Probeer het opnieuw.");
    await zetOpdracht("bericht_sturen", data.id, door);
    await log(`Stemevent klaargezet met ${opties.length} opties → #${kanaal}`, door);
    return ok(`De bot plaatst het stembericht binnen 30 seconden in #${kanaal} en zet de ${opties.length} reacties eronder.`);
  });
}

export async function zetUitslag(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const id = tekst(fd, "id");
    const { count } = await db().from("bot_opdrachten").select("id", { count: "exact", head: true })
      .in("soort", ["stem_uitslag", "stemmen_tellen"]).in("status", ["wachtend", "bezig"]).contains("payload", { bericht_id: id });
    if (count) return fout("De bot is hier al mee bezig.");
    await zetOpdracht("stem_uitslag", id, door);
    await log("Uitslag stemevent aangevraagd", door);
    return ok("De bot telt de stemmen en zet de uitslag binnen 30 seconden onder het stembericht. Er komt geen nieuw bericht bij.");
  });
}

export async function zetStemAfgesloten(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const id = tekst(fd, "id");
    const dicht = tekst(fd, "dicht") === "ja";
    const rijen = await schrijf<{ titel: string }[]>(db().from("verzonden_berichten")
      .update({ afgesloten_op: dicht ? new Date().toISOString() : null }).eq("id", id).select("titel"));
    if (!rijen?.length) return fout("Stembericht niet gevonden.");
    await log(`Stemming ${dicht ? "afgesloten" : "heropend"}: ${rijen[0].titel}`, door);
    return ok(dicht ? "Afgesloten. Hij staat nu bij Afgelopen." : "Heropend.");
  });
}

/** Een stemming uit het dashboard halen. Het bericht in Discord blijft staan. */
export async function verwijderStem(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const rijen = await schrijf<{ titel: string }[]>(db().from("verzonden_berichten")
      .delete().eq("id", tekst(fd, "id")).not("opties", "is", null).select("titel"));
    if (!rijen?.length) return fout("Stemming niet gevonden.");
    await log(`Stemming verwijderd: ${rijen[0].titel}`, door, "waarschuwing");
    return ok("Verwijderd.");
  });
}

// ------------------------------------------------------------------ los bericht

/** Plaats een bericht in Discord. Gemini vult hooguit het tekstveld; wat hier staat gaat eruit. */
export async function verstuurBericht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd("/berichten", async (door) => {
    const inhoud = await metEmoji(String(fd.get("tekst") ?? "").replace(/\r\n/g, "\n").trim());
    const kanaal = tekst(fd, "kanaal");
    if (!inhoud) return fout("Het bericht is leeg.", "tekst");
    if (lengte(inhoud) > maxBericht(false)) return fout(`Het bericht is ${lengte(inhoud)} tekens, maximaal ${maxBericht(false)}.`, "tekst");
    if (!(KANAAL_KEUZES as readonly string[]).includes(kanaal)) return fout("Kies een kanaal.", "kanaal");
    if (await netGeplaatst(kanaal, inhoud)) return fout(AL_GEPLAATST);
    const titel = berichtTitel(inhoud);
    const bericht = await schrijf<{ id: string }>(db().from("verzonden_berichten").insert({
      titel, soort: "bericht", kanaal, inhoud, reacties: [], door,
    }).select("id").single());
    try {
      await zetOpdracht("bericht_sturen", bericht.id, door);
    } catch (e) {
      // Weg met het halve bericht, anders komt het naast een nieuwe poging ook nog in Discord.
      await db().from("verzonden_berichten").delete().eq("id", bericht.id).is("message_id", null);
      throw e;
    }
    const aiTekst = String(fd.get("ai_tekst") ?? "");
    let geleerd = fd.get("leren") === "ja" && !!aiTekst && isCorrectie(aiTekst, inhoud) && (await isEigenaar());
    if (geleerd) {
      // Het bericht is al onderweg: een mislukt voorbeeld mag dat niet als fout tonen.
      // Het begin "los bericht" herkent de bot (LOS_BERICHT in ai_voorbeelden.py).
      const { error } = await db().from("ai_voorbeelden").insert({
        soort: "aankondiging", event_type: null, situatie: "los bericht: bericht", tekst: inhoud, bron: "correctie", door,
      });
      if (error) { console.error("AI-voorbeeld niet opgeslagen:", error.message); geleerd = false; }
    }
    await log(`Bericht klaargezet: ${titel} → #${kanaal}`, door, "info", { actie: "ai.bericht_versturen", details: { voorbeeld: geleerd } });
    return ok("Onderweg naar Discord.");
  });
}
