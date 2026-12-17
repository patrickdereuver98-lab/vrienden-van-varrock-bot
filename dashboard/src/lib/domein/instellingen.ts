import gedeeld from "@/lib/gedeeld/instellingen.json";

export const FEATURES: Record<string, string> = gedeeld.features;
export const KANALEN: Record<string, string> = gedeeld.kanalen;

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
