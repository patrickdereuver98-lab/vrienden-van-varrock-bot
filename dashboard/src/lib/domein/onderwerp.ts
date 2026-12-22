// Eén zoekbalk voor events, stemmingen en berichten: wat is er gekozen? Puur, getest.

import { BOSSES, SKILLS, metricLabel } from "./osrs";
import { emojiSleutel, type StemOptie } from "./stemevent";
import { bevatAlles, normaliseer } from "./zoek";

export type OnderwerpSoort = "boss" | "skill" | "item" | "wiki" | "eigen";
export type Onderwerp = { naam: string; soort: OnderwerpSoort; metric: string | null; icoon: string | null };

export const SOORT_NAAM: Record<OnderwerpSoort, string> = {
  boss: "Boss", skill: "Skill", item: "Item", wiki: "Wiki", eigen: "Eigen",
};
export const GROEP: Record<OnderwerpSoort, string> = {
  boss: "Bosses", skill: "Skills", item: "Items", wiki: "Activiteiten", eigen: "Overig",
};

/** Bijnamen die niet uit de beginletters volgen. */
const BIJNAMEN: Record<string, string> = {
  jad: "tztok_jad", zuk: "tzkal_zuk", inferno: "tzkal_zuk", cox: "chambers_of_xeric", raids: "chambers_of_xeric",
  cg: "the_corrupted_gauntlet", kq: "kalphite_queen", bandos: "general_graardor", zammy: "kril_tsutsaroth",
  sara: "commander_zilyana", arma: "kreearra", dks: "dagannoth_prime", vork: "vorkath", wt: "wintertodt",
  rc: "runecrafting", wc: "woodcutting", fm: "firemaking", hp: "hitpoints", con: "construction", agi: "agility",
};

/** Beginletters, met en zonder lidwoorden: "tob" → Theatre of Blood, "kbd" → King Black Dragon, "gg" → Grotesque Guardians. */
function afkortingen(metric: string): string[] {
  const woorden = metric.split("_");
  const zonder = woorden.filter((w) => w !== "the");
  const letters = (w: string[]) => w.map((x) => x[0]).join("");
  return zonder.length > 1 ? [letters(zonder), letters(zonder.filter((w) => w !== "of"))] : [];
}

/** Bosses en skills die Wise Old Man bijhoudt en die bij de zoekterm passen; afkorting en beginletters eerst. */
export function zoekMetrics(zoek: string, max = 8): Onderwerp[] {
  const woorden = normaliseer(zoek).split(" ").filter(Boolean);
  if (!woorden.length) return [];
  const kort = woorden.join("");
  const afgekort = (m: string) => BIJNAMEN[kort] === m || (kort.length >= 2 && afkortingen(m).includes(kort));
  const uit = (metrics: readonly string[], soort: "boss" | "skill"): Onderwerp[] => metrics
    .filter((m) => m !== "overall" && (afgekort(m) || bevatAlles(woorden, [m, metricLabel(m)])))
    .map((m) => ({ naam: metricLabel(m), soort, metric: m, icoon: null }));
  const begint = (o: Onderwerp) => (afgekort(o.metric!) ? 0 : normaliseer(o.naam).startsWith(woorden[0]) ? 1 : 2);
  return [...uit(SKILLS, "skill"), ...uit(BOSSES, "boss")]
    .sort((a, b) => begint(a) - begint(b) || a.naam.localeCompare(b.naam, "nl")).slice(0, max);
}

/** Eerst bosses en skills, dan wikipagina's, dan items; dezelfde naam komt één keer voor. */
export function voegSamen(metrics: Onderwerp[], paginas: Onderwerp[], items: Onderwerp[]): Onderwerp[] {
  const gezien = new Set<string>();
  const itemNamen = new Set(items.map((i) => normaliseer(i.naam)));
  return [...metrics, ...paginas.filter((p) => !itemNamen.has(normaliseer(p.naam))), ...items].filter((o) => {
    const sleutel = normaliseer(o.naam);
    if (gezien.has(sleutel)) return false;
    gezien.add(sleutel);
    return true;
  });
}

const RESERVE = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟", "🇦", "🇧", "🇨", "🇩", "🇪", "🇫", "🇬", "🇭", "🇮", "🇯", "🇰"];

/**
 * Emoji voor een stemoptie: eerder gebruikt bij deze naam, anders een server-emoji die zo heet,
 * anders het eerste vrije cijfer of letter.
 */
export function kiesEmoji(naam: string, eerder: StemOptie[], serverEmojis: string[], gebruikt: string[]): string {
  const bezet = new Set(gebruikt.filter(Boolean).map(emojiSleutel));
  const kort = (s: string) => normaliseer(s).replace(/[^a-z0-9]/g, "");
  const bekend = eerder.find((o) => normaliseer(o.naam) === normaliseer(naam))?.emoji;
  const eigen = serverEmojis.find((e) => kort(/:([A-Za-z0-9_]+):/.exec(e)?.[1] ?? "") === kort(naam));
  return [bekend, eigen, ...RESERVE].find((e) => !!e && !bezet.has(emojiSleutel(e))) ?? "";
}

/** De rest van de naam die je aan het typen bent, voor het grijze aanvullen. */
export function aanvulling(zoek: string, namen: string[]): string {
  if (zoek.length < 2) return "";
  const naam = namen.find((n) => n.length > zoek.length && n.toLowerCase().startsWith(zoek.toLowerCase()));
  return naam ? naam.slice(zoek.length) : "";
}

/** Waar de keuze op de Events-pagina heen gaat. */
export function nieuwEventHref(o: Onderwerp): string {
  const q: Record<string, string> = o.soort === "boss" ? { soort: "BOTW", metric: o.metric! }
    : o.soort === "skill" ? { soort: "SOTW", metric: o.metric! }
      : o.soort === "item" ? { soort: "DROP", item: o.naam }
        : { soort: "LOS", titel: o.naam };
  return `/events/nieuw?${new URLSearchParams(q)}`;
}
