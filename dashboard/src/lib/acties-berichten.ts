"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import { isCorrectie } from "@/lib/domein/ai";
import { berichtTitel, lengte, maxBericht } from "@/lib/domein/bericht";
import { leesInplanmoment } from "@/lib/domein/inplannen";
import { datumTekst } from "@/lib/domein/tijd";
import {
  bouwStemming, controleerOpties, MAX_STEMBERICHT, normaliseerEmoji, type StemOptie,
} from "@/lib/domein/stemevent";
import { KANAAL_KEUZES } from "@/lib/domein/templates";
import { serverEmojis } from "@/lib/data";
import { metEmoji } from "@/lib/emoji-tekst";
import { isEigenaar } from "@/lib/auth";
import { db } from "@/lib/supabase/admin";

/** Stemevents staan onder Events, hun berichten ook onder Berichten > Geplaatst: beide verversen. */
const STEM_PAD = "*";

async function netGeplaatst(kanaal: string, inhoud: string, moment = new Date()): Promise<boolean> {
  // Rond het moment van plaatsen: dezelfde tekst op een andere dag inplannen mag gewoon.
  const rond = (minuten: number) => new Date(moment.getTime() + minuten * 60_000).toISOString();
  const { count } = await db().from("verzonden_berichten").select("id", { count: "exact", head: true })
    .eq("kanaal", kanaal).eq("inhoud", inhoud).gte("created_at", rond(-2)).lte("created_at", rond(2));
  return !!count;
}
const AL_GEPLAATST = "Precies dit bericht is net al geplaatst. Kijk bij Berichten > Geplaatst.";

async function zetOpdracht(soort: "bericht_sturen" | "stemmen_tellen" | "stem_uitslag", berichtId: string, door: string,
  vanaf?: Date) {
  // Zonder inplannen gaat de kolom niet mee, zodat versturen ook zonder de migratie werkt.
  await schrijf(db().from("bot_opdrachten").insert({
    soort, aangevraagd_door: door, payload: { bericht_id: berichtId }, ...(vanaf ? { uitvoeren_vanaf: vanaf.toISOString() } : {}),
  }));
}

/** Zet het versturen klaar, meteen of vanaf `vanaf`. */
async function zetVersturen(berichtId: string, door: string, vanaf?: Date) {
  try {
    await zetOpdracht("bericht_sturen", berichtId, door, vanaf);
  } catch (e) {
    // Weg met het halve bericht, anders komt het naast een nieuwe poging ook nog in Discord.
    await db().from("verzonden_berichten").delete().eq("id", berichtId).is("message_id", null);
    throw e;
  }
}

/** "Later versturen" uit het formulier: undefined = meteen. */
function leesLater(fd: FormData): { vanaf?: Date; moment?: string; fout?: string } {
  if (fd.get("later") !== "ja") return {};
  const uitkomst = leesInplanmoment(tekst(fd, "versturen_op"));
  return "fout" in uitkomst ? { fout: uitkomst.fout } : { vanaf: uitkomst.moment, moment: datumTekst(tekst(fd, "versturen_op"))! };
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
    const inhoud = await metEmoji(bouwStemming(tekst(fd, "intro"), opties));
    if (inhoud.length > MAX_STEMBERICHT) {
      return fout(`Het bericht wordt ${inhoud.length} tekens. Houd het onder ${MAX_STEMBERICHT}, dan past de uitslag er later nog onder.`);
    }
    const later = leesLater(fd);
    if (later.fout) return fout(later.fout, "versturen_op");
    if (await netGeplaatst(kanaal, inhoud, later.vanaf)) return fout(AL_GEPLAATST);
    await bewaarOpties(opties);
    const { data, error } = await db().from("verzonden_berichten").insert({
      titel: `Stemevent: ${opties.map((o) => o.naam).join(", ")}`.slice(0, 120), soort: "poll", kanaal, inhoud,
      reacties: opties.map((o) => o.emoji), door,
      // Ingepland: de datum is het moment van plaatsen, ook voor de sortering en de 14 dagen van een stemming.
      ...(later.vanaf ? { created_at: later.vanaf.toISOString() } : {}),
      opties: opties.map((o) => ({ emoji: o.emoji, naam: o.naam, groep: o.groep, metric: o.metric ?? null })),
    }).select("id").single();
    if (error || !data?.id) return fout("Opslaan mislukt. Probeer het opnieuw.");
    await zetVersturen(data.id, door, later.vanaf);
    await log(`Stemevent ${later.moment ? `ingepland voor ${later.moment}` : "klaargezet"} met ${opties.length} opties → #${kanaal}`, door);
    if (later.moment) return ok(`Ingepland voor ${later.moment} in #${kanaal}. Annuleren kan bij Berichten.`);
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
    // Stond hij nog ingepland, dan hoeft de bot er niet meer aan te beginnen.
    await db().from("bot_opdrachten").delete().eq("soort", "bericht_sturen").eq("status", "wachtend")
      .contains("payload", { bericht_id: tekst(fd, "id") });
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
    const later = leesLater(fd);
    if (later.fout) return fout(later.fout, "versturen_op");
    if (await netGeplaatst(kanaal, inhoud, later.vanaf)) return fout(AL_GEPLAATST);
    const titel = berichtTitel(inhoud);
    const bericht = await schrijf<{ id: string }>(db().from("verzonden_berichten").insert({
      titel, soort: "bericht", kanaal, inhoud, reacties: [], door,
      ...(later.vanaf ? { created_at: later.vanaf.toISOString() } : {}),
    }).select("id").single());
    await zetVersturen(bericht.id, door, later.vanaf);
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
    await log(`Bericht ${later.moment ? `ingepland voor ${later.moment}` : "klaargezet"}: ${titel} → #${kanaal}`, door, "info",
      { actie: "ai.bericht_versturen", details: { voorbeeld: geleerd } });
    return ok(later.moment ? `Ingepland voor ${later.moment}.` : "Onderweg naar Discord.");
  });
}

/** Een ingepland bericht of stemming weghalen, zolang de bot er nog niet aan begonnen is. */
export async function annuleerIngepland(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const id = Number(tekst(fd, "id"));
    if (!Number.isInteger(id)) return fout("Niet gevonden.");
    // Eerst de opdracht, en alleen als die nog wacht: anders plaatst de bot een bericht dat al weg is.
    const rijen = await schrijf<{ payload: { bericht_id?: string } | null }[]>(db().from("bot_opdrachten").delete()
      .eq("id", id).eq("soort", "bericht_sturen").eq("status", "wachtend").select("payload"));
    const berichtId = rijen?.[0]?.payload?.bericht_id;
    if (!berichtId) return fout("Te laat om te annuleren: de bot verstuurt het al.");
    const weg = await schrijf<{ titel: string }[]>(db().from("verzonden_berichten").delete()
      .eq("id", berichtId).is("message_id", null).select("titel"));
    await log(`Ingepland bericht geannuleerd: ${weg?.[0]?.titel ?? berichtId}`, door);
    return ok("Geannuleerd. Het wordt niet verstuurd.");
  });
}
