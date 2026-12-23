// Bericht of poll laten schrijven door Gemini: wat staff invult → feiten voor de bot. Puur.
// De bot (`GeminiWriter.schrijf_bericht`) krijgt alles kant-en-klaar en rekent of raadt zelf niets.

import { eigenNaam } from "./emoji";
import { prijsRegels, prijzenUit } from "./events";
import { BOSSES, metricLabel, SKILLS } from "./osrs";
import { bouwStemBericht, emojiSleutel, groepeer, MAX_STEMBERICHT, normaliseerEmoji, type StemOptie } from "./stemevent";
import { isEmoji, MAX_REACTIES } from "./templates";
import { datumTekst, utcNaarLokaalVeld } from "./tijd";

export const MAX_CONCEPT = 1900;
export const maxBericht = (stemmen: boolean) => (stemmen ? MAX_STEMBERICHT : MAX_CONCEPT);

/** Tekens zoals de bot en de database ze tellen: een emoji is er één, geen twee. */
export const lengte = (tekst: string) => [...tekst].length;

/** Afkappen zonder een emoji doormidden te knippen (een halve emoji weigert de database). */
export const knip = (tekst: string, max: number) => [...tekst].slice(0, max).join("");

/** Snelkeuzes; staff mag ook zelf iets typen. */
export const EVENT_SOORTEN = ["Boss of the Week", "Skill of the Week", "PvM-event", "Skilling-event", "Drop-event", "Bingo", "Clanavond", "Mededeling"];

export type BerichtInvoer = {
  soort_event: string; titel: string; opties: StemOptie[]; stemmen: boolean;
  /** Waarden van datetime-local-velden (NL-tijd), of leeg. */
  wanneer: string; einde: string;
  world: string; locatie: string; prijzen: string; wens: string;
};

/** Zo staat het in `ai_concepten.invoer`: de invoer plus wat de bot nodig heeft. */
export type ConceptInvoer = BerichtInvoer & {
  event_type: "BOTW" | "SOTW" | "DROP" | null;
  feiten: string; opties_tekst: string; vaste_tekst: string; aanpassing?: string;
};

export const LEGE_INVOER: BerichtInvoer = {
  soort_event: "", titel: "", opties: [], stemmen: false, wanneer: "", einde: "", world: "", locatie: "", prijzen: "", wens: "",
};

export function eventTypeVan(soort: string): ConceptInvoer["event_type"] {
  const s = soort.trim().toLowerCase();
  if (s === "botw" || s === "boss of the week") return "BOTW";
  if (s === "sotw" || s === "skill of the week") return "SOTW";
  return s === "drop" || s === "drop-event" ? "DROP" : null;
}

const RESERVE = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟",
  "🇦", "🇧", "🇨", "🇩", "🇪", "🇫", "🇬", "🇭", "🇮", "🇯"];
const kaal = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Elke optie een eigen emoji, want daarop wordt gestemd: de gekozen emoji, anders een server-emoji met
 * dezelfde naam, anders een cijfer. Dubbele krijgen ook een cijfer.
 */
export function metEigenEmoji(opties: StemOptie[], serverEmojis: string[]): StemOptie[] {
  const gebruikt = new Set<string>();
  const neem = (e: string | undefined) => {
    if (!e || !isEmoji(e) || gebruikt.has(emojiSleutel(e))) return null;
    gebruikt.add(emojiSleutel(e));
    return e;
  };
  // Eerst wat staff zelf koos, zodat een automatische keuze die nooit inpikt.
  const zelf = opties.map((o) => neem(normaliseerEmoji(o.emoji ?? "", serverEmojis)));
  return opties.map((o, i) => ({
    ...o,
    emoji: zelf[i] ?? neem(serverEmojis.find((e) => kaal(eigenNaam(e)) === kaal(o.naam)))
      ?? RESERVE.reduce<string | null>((g, e) => g ?? neem(e), null) ?? "",
  }));
}

function optiesTekst(opties: StemOptie[]): string {
  const groepen = groepeer(opties);
  const regels = (g: StemOptie[]) => g.map((o) => `${o.emoji} ${o.naam.trim()}`).join("\n");
  return groepen.length > 1 ? groepen.map((g) => `**${g.groep}**\n${regels(g.opties)}`).join("\n\n") : regels(opties);
}

/** Eerste probleem met de invoer: [veld, melding], of null. */
export function controleerInvoer(i: BerichtInvoer): [string, string] | null {
  if (!i.soort_event.trim()) return ["soort_event", "Kies of typ wat voor event of bericht het is."];
  if (i.opties.length > MAX_REACTIES) return ["zoek-onderwerp", `Kies er maximaal ${MAX_REACTIES}.`];
  if (i.stemmen && i.opties.length < 2) return ["zoek-onderwerp", "Kies minstens 2 bosses of activiteiten om op te stemmen."];
  if (i.wanneer && !datumTekst(i.wanneer)) return ["wanneer", "Deze datum klopt niet."];
  if (i.einde && !datumTekst(i.einde)) return ["einde", "Deze datum klopt niet."];
  if (i.wanneer && i.einde && i.einde <= i.wanneer) return ["einde", "Het einde ligt vóór de start."];
  return null;
}

/** Alles wat de bot nodig heeft om te schrijven, inclusief de vaste tekst voor als Gemini niet reageert. */
export function maakConceptInvoer(i: BerichtInvoer, serverEmojis: string[]): ConceptInvoer {
  const opties = i.stemmen ? metEigenEmoji(i.opties, serverEmojis) : i.opties;
  const namen = opties.map((o) => o.naam.trim()).join(", ");
  const world = i.world.trim();
  const regels: [string, string | null][] = [
    ["Soort", i.soort_event], ["Naam", i.titel],
    [i.stemmen ? "Waar leden op kunnen stemmen" : "Gaat over", namen],
    ["Start", datumTekst(i.wanneer)], ["Einde", datumTekst(i.einde)],
    ["World", world], ["Verzamelplek", i.locatie], ["Prijzen", i.prijzen],
    ["Wens van de staff over inhoud of toon", i.wens],
  ];
  const feiten = regels.filter(([, w]) => w?.trim()).map(([k, w]) => `- ${k}: ${w!.trim()}`).join("\n");

  const kop = i.titel.trim() || i.soort_event.trim();
  const einde = datumTekst(i.einde);
  const extra = [einde && `- Einde: ${einde}`, i.prijzen.trim() && `- Prijzen: ${i.prijzen.trim()}`].filter(Boolean).join("\n");
  const vast = bouwStemBericht({
    aanhef: "Hoi Vrienden!",
    intro: i.stemmen
      ? `**${kop}**\nStem mee: klik onder dit bericht op het icoontje van jouw keuze.`
      : `**${kop}**${namen ? `\n${namen}` : ""}`,
    wanneer: i.wanneer, world, locatie: i.locatie, extra, slot: "Tot dan!", opties: [],
  });
  const opties_tekst = i.stemmen ? optiesTekst(opties) : "";
  return {
    ...i, opties, event_type: eventTypeVan(i.soort_event), feiten, opties_tekst,
    vaste_tekst: [vast, opties_tekst].filter(Boolean).join("\n\n"),
  };
}

/** Invoer uit een formulier (JSON) of uit de database, opgeschoond. */
export function leesInvoer(ruw: unknown): BerichtInvoer {
  const o = (ruw && typeof ruw === "object" ? ruw : {}) as Record<string, unknown>;
  const t = (k: string, max: number) => (typeof o[k] === "string" ? knip((o[k] as string).trim(), max) : "");
  const opties = (Array.isArray(o.opties) ? o.opties : []).filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({
      groep: knip(String(x.groep ?? "").trim(), 60) || "Opties", naam: knip(String(x.naam ?? "").trim(), 80),
      emoji: String(x.emoji ?? "").trim().slice(0, 80), metric: typeof x.metric === "string" && x.metric ? x.metric : null,
    })).filter((x) => x.naam);
  return {
    soort_event: t("soort_event", 60), titel: t("titel", 90), opties, stemmen: o.stemmen === true,
    wanneer: t("wanneer", 16), einde: t("einde", 16), world: t("world", 40), locatie: t("locatie", 120),
    prijzen: t("prijzen", 600), wens: t("wens", 600),
  };
}

/** Alles waaruit je kunt kiezen: eerst de eigen optielijst, dan de overige bosses en skills. */
export function onderwerpen(eigen: StemOptie[]): StemOptie[] {
  const bekend = new Set(eigen.flatMap((o) => [o.metric, kaal(o.naam)]));
  const rest = (metrics: readonly string[], groep: string) => metrics
    .filter((m) => !bekend.has(m) && !bekend.has(kaal(metricLabel(m))))
    .map((m) => ({ groep, naam: metricLabel(m), emoji: "", metric: m }));
  return [...eigen, ...rest(BOSSES, "PvM-bosses"), ...rest(SKILLS, "Skills")];
}

type EventGegevens = { type: string; title: string; metric: string; starts_at: string; ends_at: string; prijzen: unknown };
const TYPE_SOORT: Record<string, string> = { BOTW: "Boss of the Week", SOTW: "Skill of the Week", DROP: "Drop-event" };

/** Formulier vooraf invullen vanuit een event (/berichten?event=<id>). Alles blijft aan te passen. */
export function invoerVanEvent(e: EventGegevens, keuzes: StemOptie[]): BerichtInvoer {
  const optie = e.metric ? keuzes.find((o) => o.metric === e.metric) : undefined;
  return {
    ...LEGE_INVOER, soort_event: TYPE_SOORT[e.type] ?? "Clan-event", titel: e.title,
    opties: optie ? [{ groep: optie.groep, naam: optie.naam, emoji: optie.emoji, metric: e.metric }] : [],
    wanneer: utcNaarLokaalVeld(e.starts_at), einde: utcNaarLokaalVeld(e.ends_at),
    prijzen: prijsRegels(prijzenUit(e.prijzen)).map((p) => `${p.plek}. ${p.prijs}`).join(", "),
  };
}

/** Stemopties waarvan de emoji niet meer in de tekst staat: dan weten leden niet waar die reactie voor is. */
export function ontbrekendeOpties(tekst: string, opties: StemOptie[]): string[] {
  const kort = tekst.replace(/\uFE0F/g, "");
  return opties.filter((o) => !kort.includes(o.emoji.replace(/\uFE0F/g, ""))).map((o) => o.naam);
}

/** Titel voor de lijst met geplaatste berichten: de eerste regel zonder opmaak. */
export function berichtTitel(inhoud: string): string {
  const regel = inhoud.split("\n").map((r) => r.replace(/<a?:(\w+):\d+>/g, "").replace(/[*_~`#>|]/g, "").trim()).find(Boolean);
  return knip(regel ?? "Bericht", 80);
}
