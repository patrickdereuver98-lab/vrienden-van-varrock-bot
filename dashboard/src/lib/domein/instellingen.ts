import gedeeld from "@/lib/gedeeld/instellingen.json";

export const FEATURES: Record<string, string> = gedeeld.features;
export const KANALEN: Record<string, string> = gedeeld.kanalen;
/** De AI-schakelaar hoort bij de AI-instellingen (alleen de eigenaar), niet bij de gewone functies. */
export const AI_FEATURE = "ai_teksten";
/** Schakelaars per plek in het dashboard: bot-algemeen en events. */
export const FEATURES_ALGEMEEN = ["welkom", "felicitaties", "rankups", "dms"] as const;
export const FEATURES_EVENTS = ["events", "event_concepten", "bingo"] as const;
export const BOT = gedeeld.bot; // { prefix_standaard, prefix_max, bijnaam_max }

/** Zelfde regels als controleer_prefix in de bot. Foutmelding of null. */
export function controleerPrefix(prefix: string): string | null {
  if (!prefix || prefix.length > BOT.prefix_max) return `De prefix moet 1 tot ${BOT.prefix_max} tekens zijn.`;
  if (/\s/.test(prefix) || prefix.startsWith("/")) {
    return "De prefix mag geen spaties bevatten en niet met / beginnen (dat is voor slash-commando's).";
  }
  return null;
}

/** Zelfde regels als controleer_bijnaam in de bot. Leeg = geen bijnaam. */
export function controleerBijnaam(bijnaam: string): string | null {
  return [...bijnaam].length > BOT.bijnaam_max ? `De bijnaam mag maximaal ${BOT.bijnaam_max} tekens zijn (grens van Discord).` : null;
}

/** Kanaal- of rol-ID valideren (17 tot 20 cijfers). Leeg = null. Gooit bij ongeldige invoer. */
export function parseDiscordId(tekst: string | null | undefined): string | null {
  const schoon = (tekst ?? "").trim().replace(/^[#<@&]+/, "").replace(/>$/, "");
  if (!schoon) return null;
  if (!/^\d{17,20}$/.test(schoon)) throw new Error(`'${tekst}' is geen geldige Discord-ID (17 tot 20 cijfers).`);
  return schoon;
}

export function parseUurMinuut(tekst: string): string {
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(tekst ?? "");
  if (!m || +m[1] > 23 || +m[2] > 59) throw new Error(`Ongeldige tijd '${tekst}'. Gebruik UU:MM, bijvoorbeeld 10:00.`);
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

export function geheelGetal(tekst: FormDataEntryValue | null, min: number, max: number, naam: string): number {
  const n = Number(tekst);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${naam} moet een heel getal tussen ${min} en ${max} zijn.`);
  return n;
}
