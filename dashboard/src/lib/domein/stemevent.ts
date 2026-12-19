// Stemevent: een stembericht dat wordt opgebouwd uit de opties die staff kiest.
// Puur, zonder database: de server action en de voorvertoning gebruiken dezelfde functies.

import { emojiId, isEmoji, MAX_REACTIES } from "./templates";
import { datumTekst } from "./tijd";

/** Ruimte voor de uitslag die de bot later onder het bericht zet. */
export const MAX_STEMBERICHT = 1800;

export type StemOptie = {
  id?: string; groep: string; naam: string; emoji: string; metric?: string | null; volgorde?: number;
};

export type StemInvoer = {
  aanhef: string;
  intro: string;
  /** Waarde van een datetime-local-veld (NL-tijd), of leeg. */
  wanneer: string;
  world: string;
  locatie: string;
  extra: string;
  slot: string;
  opties: StemOptie[];
};

export const STANDAARD_TEKST = {
  aanhef: "Hoi Vrienden <:VVV:1081190829416263740>",
  intro: "Het is weer tijd voor een gezamenlijk event! Ook deze keer bepalen jullie wat we gaan doen. "
    + "Breng je stem uit door onder dit bericht te reageren met het bijbehorende icoontje.",
  extra: "",
  slot: "De activiteit met de meeste stemmen wordt gekozen voor het event.\n\nTot dan! <:OSRSwave:1084568006912385185>",
} as const;

/** Vergelijkbare vorm van een emoji: eigen emoji op id, gewone zonder variantteken (zoals de bot). */
export function emojiSleutel(tekst: string): string {
  return emojiId(tekst) ?? tekst.trim().replace(/\uFE0F/g, "");
}

/**
 * Wat staff in het emojiveld typt → wat Discord nodig heeft. `:wintertodt:` of `wintertodt`
 * wordt `<:wintertodt:id>` als de bot die emoji kent; een gewone emoji of `<:naam:id>` blijft staan.
 */
export function normaliseerEmoji(invoer: string, serverEmojis: string[]): string {
  const t = invoer.trim();
  if (!t || isEmoji(t)) return t;
  const naam = /^:?([A-Za-z0-9_]{2,32}):?$/.exec(t)?.[1];
  if (!naam) return t;
  const lager = naam.toLowerCase();
  return serverEmojis.find((e) => /:([A-Za-z0-9_]+):/.exec(e)?.[1].toLowerCase() === lager) ?? t;
}

/** Server-emoji die op de zoekterm lijken, voor suggesties onder het emojiveld. */
export function zoekServerEmoji(invoer: string, serverEmojis: string[], max = 8): string[] {
  const q = invoer.trim().replace(/^:|:$/g, "").toLowerCase();
  if (q.length < 2 || isEmoji(invoer.trim())) return [];
  const naam = (e: string) => /:([A-Za-z0-9_]+):/.exec(e)?.[1].toLowerCase() ?? "";
  return serverEmojis.filter((e) => naam(e).includes(q))
    .sort((a, b) => Number(!naam(a).startsWith(q)) - Number(!naam(b).startsWith(q)) || naam(a).localeCompare(naam(b)))
    .slice(0, max);
}

/** Opties per groep, groepen in de volgorde waarin ze voor het eerst voorkomen. */
export function groepeer(opties: StemOptie[]): { groep: string; opties: StemOptie[] }[] {
  const groepen: { groep: string; opties: StemOptie[] }[] = [];
  for (const o of opties) {
    const naam = o.groep.trim() || "Opties";
    const g = groepen.find((x) => x.groep === naam);
    if (g) g.opties.push(o); else groepen.push({ groep: naam, opties: [o] });
  }
  return groepen;
}

/** Het bericht zoals het in Discord komt. Lege velden vallen weg, zodat er nooit [Placeholder] blijft staan. */
export function bouwStemBericht(i: StemInvoer): string {
  const blokken: string[] = [];
  if (i.aanhef.trim()) blokken.push(i.aanhef.trim());
  if (i.intro.trim()) blokken.push(i.intro.trim());

  const wanneer: string[] = [];
  const datum = datumTekst(i.wanneer);
  if (datum) wanneer.push(`- ${datum[0].toUpperCase()}${datum.slice(1)}`);
  if (i.world.trim()) wanneer.push(`- We verzamelen in ${/^\d+$/.test(i.world.trim()) ? `world ${i.world.trim()}` : i.world.trim()}`);
  if (i.locatie.trim()) wanneer.push(`- Locatie: ${i.locatie.trim()}`);
  if (wanneer.length) blokken.push(["🗓 **Wanneer?**", ...wanneer].join("\n"));

  for (const g of groepeer(i.opties)) {
    blokken.push([`**${g.groep}**`, ...g.opties.map((o) => `${o.emoji.trim()} ${o.naam.trim()}`)].join("\n"));
  }

  if (i.extra.trim()) blokken.push(`🗒 **Aanvullende informatie**\n${i.extra.trim()}`);
  if (i.slot.trim()) blokken.push(i.slot.trim());
  return blokken.join("\n\n");
}

/** Eerste probleem met de gekozen opties, of null als alles klopt. */
export function controleerOpties(opties: StemOptie[]): string | null {
  if (opties.length < 2) return "Kies minstens 2 opties om op te stemmen.";
  if (opties.length > MAX_REACTIES) return `Maximaal ${MAX_REACTIES} opties: Discord staat niet meer reacties onder één bericht toe.`;
  const gezien = new Map<string, string>();
  for (const o of opties) {
    if (!o.naam.trim()) return "Een optie heeft geen naam.";
    if (!isEmoji(o.emoji)) {
      return `${o.naam}: "${o.emoji || "leeg"}" is geen emoji die de bot kan gebruiken. Kies een gewone emoji of een eigen emoji uit de lijst.`;
    }
    const sleutel = emojiSleutel(o.emoji);
    const eerder = gezien.get(sleutel);
    if (eerder) return `${eerder} en ${o.naam} hebben dezelfde emoji. Geef elke optie een eigen emoji, anders kun je de stemmen niet uit elkaar houden.`;
    gezien.set(sleutel, o.naam);
  }
  return null;
}

/** BOTW of SOTW voor een WOM-metric, zodat de winnaar meteen als event te plannen is. */
export function eventSoort(metric: string | null | undefined, bosses: readonly string[], skills: readonly string[]): "BOTW" | "SOTW" | null {
  if (!metric) return null;
  if (bosses.includes(metric)) return "BOTW";
  if (skills.includes(metric)) return "SOTW";
  return null;
}
