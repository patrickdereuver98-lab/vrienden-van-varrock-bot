"use server";

import { beveiligd, fout, log, ok, schrijf, tekst, type ActieResultaat } from "@/lib/actie-hulp";
import {
  bouwStemBericht, controleerOpties, MAX_STEMBERICHT, normaliseerEmoji, type StemOptie,
} from "@/lib/domein/stemevent";
import { KANAAL_KEUZES, parseReacties, variabelen, vulIn, type Template } from "@/lib/domein/templates";
import { datumTekst, lokaalNaarUtc } from "@/lib/domein/tijd";
import { serverEmojis } from "@/lib/data";
import { metEmoji, metEmojis } from "@/lib/emoji-tekst";
import { db } from "@/lib/supabase/admin";

const PAD = "/berichten";
/** Stemevents staan onder Events, hun berichten ook onder Berichten > Geplaatst: beide verversen. */
const STEM_PAD = "*";

async function haalTemplate(id: string): Promise<Template | null> {
  const { data } = await db().from("bericht_templates").select("*").eq("id", id).maybeSingle();
  return (data as Template | null) ?? null;
}

/** Precies dit bericht net al klaargezet? Dan was het een tweede klik, geen tweede bericht. */
async function netGeplaatst(kanaal: string, inhoud: string): Promise<boolean> {
  const { count } = await db().from("verzonden_berichten").select("id", { count: "exact", head: true })
    .eq("kanaal", kanaal).eq("inhoud", inhoud).gte("created_at", new Date(Date.now() - 2 * 60_000).toISOString());
  return !!count;
}
const AL_GEPLAATST = "Precies dit bericht is net al geplaatst. Kijk bij Berichten > Geplaatst.";

async function zetOpdracht(soort: "bericht_sturen" | "stemmen_tellen" | "stem_uitslag", berichtId: string, door: string) {
  await schrijf(db().from("bot_opdrachten").insert({ soort, aangevraagd_door: door, payload: { bericht_id: berichtId } }));
}

export async function slaTemplateOp(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const id = tekst(fd, "id");
    const naam = tekst(fd, "naam").slice(0, 60);
    const soort = tekst(fd, "soort") === "poll" ? "poll" : "bericht";
    const [inhoud, ruweReacties] = await metEmojis([
      String(fd.get("inhoud") ?? "").replace(/\r\n/g, "\n").trim(), tekst(fd, "reacties"),
    ]);
    if (!naam) return fout("Geef het template een naam.", "naam");
    if (!inhoud) return fout("Het bericht is leeg.", "inhoud");
    if (inhoud.length > 2000) return fout(`Het bericht is ${inhoud.length} tekens; Discord staat er 2000 toe.`, "inhoud");
    const { reacties, fout: reactieFout } = parseReacties(ruweReacties);
    if (reactieFout) return fout(reactieFout, "reacties");
    if (soort === "poll" && reacties.length < 2) return fout("Een poll heeft minstens 2 reacties nodig om op te stemmen.", "reacties");
    const rij = { naam, soort, inhoud, reacties, updated_at: new Date().toISOString() };
    const res = id
      ? await db().from("bericht_templates").update(rij).eq("id", id)
      : await db().from("bericht_templates").insert(rij);
    if (res.error?.code === "23505") return fout("Er is al een template met deze naam.");
    await schrijf(Promise.resolve(res));
    await log(`Template ${id ? "bijgewerkt" : "aangemaakt"}: ${naam}`, door);
    return ok("Template opgeslagen.");
  });
}

export async function verwijderTemplate(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const t = await haalTemplate(tekst(fd, "id"));
    if (!t) return fout("Template niet gevonden.");
    await schrijf(db().from("bericht_templates").delete().eq("id", t.id));
    await log(`Template verwijderd: ${t.naam}`, door);
    return ok("Template verwijderd.");
  });
}

export async function verstuurBericht(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(PAD, async (door) => {
    const t = await haalTemplate(tekst(fd, "template_id"));
    if (!t) return fout("Kies een template.");
    const kanaal = tekst(fd, "kanaal");
    if (!(KANAAL_KEUZES as readonly string[]).includes(kanaal)) return fout("Kies een kanaal.");
    const waarden = Object.fromEntries(variabelen(t.inhoud).map((v) => [v, tekst(fd, `var:${v}`)]));
    const leeg = Object.entries(waarden).filter(([, w]) => !w).map(([v]) => `[${v}]`);
    if (leeg.length) return fout(`Vul nog in: ${leeg.join(", ")}.`);
    const inhoud = await metEmoji(vulIn(t.inhoud, waarden));
    if (inhoud.length > 2000) return fout(`Het bericht wordt ${inhoud.length} tekens; Discord staat er 2000 toe.`);
    if (await netGeplaatst(kanaal, inhoud)) return fout(AL_GEPLAATST);
    const { data, error } = await db().from("verzonden_berichten").insert({
      template_id: t.id, titel: t.naam, soort: t.soort, kanaal, inhoud, reacties: t.reacties, door,
    }).select("id").single();
    if (error || !data?.id) return fout("Opslaan mislukt. Probeer het opnieuw.");
    await zetOpdracht("bericht_sturen", data.id, door);
    await log(`Bericht klaargezet: ${t.naam} → #${kanaal}`, door);
    return ok(`De bot plaatst het bericht binnen 30 seconden in #${kanaal}${t.reacties.length ? " en zet de reacties eronder" : ""}.`);
  });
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

export async function verwijderStemOptie(_: ActieResultaat, fd: FormData): Promise<ActieResultaat> {
  return beveiligd(STEM_PAD, async (door) => {
    const rijen = await schrijf<{ naam: string }[]>(db().from("stem_opties").delete().eq("id", tekst(fd, "id")).select("naam"));
    if (!rijen?.length) return fout("Deze optie bestaat al niet meer.");
    await log(`Stemoptie verwijderd: ${rijen[0].naam}`, door);
    return ok(`${rijen[0].naam} staat niet meer in de lijst.`);
  });
}

/** Stemming afsluiten of heropenen. Alleen voor het dashboard: in Discord verandert er niets. */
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
