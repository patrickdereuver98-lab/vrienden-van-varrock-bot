import gedeeld from "@/lib/gedeeld/teksten.json";

export type TekstDefinitie = {
  key: string;
  titel: string;
  uitleg: string;
  placeholders: string[];
  standaard: string;
  groep: "bericht" | "ai";
};

export const DEFINITIES = gedeeld.teksten as readonly TekstDefinitie[];
export const MAX_LENGTE = 1900;
export const MAX_LENGTE_EMBED = 4000;

export const maxLengte = (key: string) => (key === "clanregels" ? MAX_LENGTE_EMBED : MAX_LENGTE);
export const definitie = (key: string) => DEFINITIES.find((d) => d.key === key);

const PLACEHOLDER = /\{(\w+)\}/g;

/** Zelfde als vul_in in de bot: onbekende placeholders blijven staan. */
export function vulIn(sjabloon: string, waarden: Record<string, string | number>, limiet = MAX_LENGTE): string {
  return sjabloon.replace(PLACEHOLDER, (heel, naam: string) => (naam in waarden ? String(waarden[naam]) : heel))
    .slice(0, limiet);
}

export function onbekendePlaceholders(key: string, tekst: string): string[] {
  const bekend = new Set(definitie(key)?.placeholders ?? []);
  const gevonden = [...tekst.matchAll(PLACEHOLDER)].map((m) => m[1]);
  return [...new Set(gevonden)].filter((p) => !bekend.has(p));
}

export const VOORBEELD: Record<string, string | number> = {
  mention: "@NieuwLid", naam: "NieuwLid", server: "Vrienden van Varrock", wie: "Jan",
  grap: "Gefeliciteerd Jan met 99 Woodcutting! Je bent vanaf nu echt een boswachter van formaat. Kei goed!", toon: "plagend",
  skill: "Woodcutting", aantal_99s: 3, rsn: "Jan", dagen: 90, van: "Bulwark", naar: "Justiciar",
  event: "Zulrah-week", plek: 1, score: "412 kc", prijs: "10M gp",
};
