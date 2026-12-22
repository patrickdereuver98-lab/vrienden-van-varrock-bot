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

/** Bosses en skills die Wise Old Man bijhoudt en die bij de zoekterm passen; beginletters eerst. */
export function zoekMetrics(zoek: string, max = 8): Onderwerp[] {
  const woorden = normaliseer(zoek).split(" ").filter(Boolean);
  if (!woorden.length) return [];
  const uit = (metrics: readonly string[], soort: "boss" | "skill"): Onderwerp[] => metrics
    .filter((m) => m !== "overall" && bevatAlles(woorden, [m, metricLabel(m)]))
    .map((m) => ({ naam: metricLabel(m), soort, metric: m, icoon: null }));
  const begint = (o: Onderwerp) => Number(!normaliseer(o.naam).startsWith(woorden[0]));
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
