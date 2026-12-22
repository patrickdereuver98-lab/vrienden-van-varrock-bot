// Veel oude aankondigingen in één keer invoeren als voorbeeld voor de AI. Puur, zonder database.

import type { AiSoort } from "./ai";

/** Meer in één keer hoeft niet; het houdt het verzoek klein. */
export const MAX_IMPORT = 100;

const STREEP = /^[ \t]*(?:-{3,}|={3,}|_{3,}|\*{3,})[ \t]*$/m;
const DATUM = String.raw`(?:vandaag|gisteren|today|yesterday|\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4})`;
const TIJD = String.raw`\d{1,2}[:.]\d{2}(?::\d{2})?(?:[ \u202f]?[AP]M)?`;
// Kop boven een gekopieerd Discord-bericht: "Patrick — 12-12-2026 20:00", soms over meerdere regels.
// Bij berichten van vandaag kan de datum ontbreken.
const KOP_DISCORD = new RegExp(String.raw`^([^\n—]{1,60}?)[ \t]*\n?[ \t]*—[ \t]*\n?[ \t]*(${DATUM}[^\n\d]{0,12})?${TIJD}[ \t]*$`, "gim");
// "[20:01] tekst", "[20:01] Patrick: tekst" en "[12-12-2026 20:01] Patrick" (export).
const KOP_HAAK = new RegExp(String.raw`^\[(${DATUM}[ ,]+)?${TIJD}\][ \t]*(?:[^\n:]{1,32}:[ \t]+)?`, "gim");
/** Zulke "namen" zijn regels uit een aankondiging ("Zaterdag — 12-12-2026 20:00"), geen afzender. */
const GEEN_NAAM = /^\W*(?:(?:de |het )?(?:start|begin|begint|eind|einde|eindigt|wanneer|datum|tijd|deadline|van|tot|inleveren|ma|di|wo|do|vr|za|zo|(?:maan|dins|woens|donder|vrij|zater|zon)dag)\b)|:\s*$/i;

const GRENS = "\u0000";

function schoon(t: string): string {
  return t.replace(/[ \t]*\((?:bewerkt|edited)\)[ \t]*$/gim, "").replace(/[ \t]+$/gm, "").trim();
}

export type LosBericht = {
  tekst: string;
  /** De regel met naam en tijd die erboven stond. Staff ziet hem, voor als het toch gewone tekst was. */
  kop: string;
};

/**
 * Splitst geplakte tekst in losse berichten. Grenzen: een regel met alleen streepjes (---), de koppen die
 * Discord meekopieert (naam en tijd), en als die er allebei niet zijn: twee of meer lege regels.
 */
export function splitsBerichten(ruw: string): LosBericht[] {
  let t = ruw.replace(/\r\n?/g, "\n").replaceAll(GRENS, "");
  let gevonden = STREEP.test(t);
  t = t.replace(new RegExp(STREEP.source, "gm"), `${GRENS}${GRENS}`);

  const naam = (n: string) => n.trim().toLowerCase();
  // Alleen een tijd ("Jan — 20:00") telt als kop als Jan ook ergens met een datum staat.
  const afzenders = new Set([...t.matchAll(KOP_DISCORD)].filter((m) => m[2] && !GEEN_NAAM.test(m[1])).map((m) => naam(m[1])));
  const grens = (kop: string) => { gevonden = true; return `${GRENS}${kop.replace(/\s+/g, " ").trim()}${GRENS}`; };
  t = t.replace(KOP_DISCORD, (heel, n: string) => (afzenders.has(naam(n)) ? grens(heel) : heel));
  // "[20:00] Verzamelen" kan ook een programma in een aankondiging zijn: zonder datum alleen een kop
  // als de tekst duidelijk uit Discord is gekopieerd.
  const uitDiscord = afzenders.size > 0 || new RegExp(KOP_HAAK.source, "i").test(t.trimStart().split("\n")[0]);
  t = t.replace(KOP_HAAK, (heel, datum?: string) => (datum || uitDiscord ? grens(heel) : heel));
  if (!gevonden) t = t.replace(/\n[ \t]*\n[ \t]*\n\s*/g, `${GRENS}${GRENS}`);

  // Na elke grens staat eerst de kop en dan de tekst: tekst, kop, tekst, kop, tekst…
  const delen = t.split(GRENS);
  const uit: LosBericht[] = [];
  for (let i = 0; i < delen.length; i += 2) {
    const tekst = schoon(delen[i]);
    if (tekst) uit.push({ tekst, kop: i ? delen[i - 1] : "" });
  }
  return uit;
}

/** Eerste gok waar een bericht voor is; staff ziet en verbetert dat in de lijst. */
export function raadSoort(tekst: string): AiSoort {
  if (/\b(uitslag|eindstand|gefeliciteerd)\b|\b(heeft|hebben|is|zijn)\b[^.!?\n]{0,40}\bgewonnen\b/i.test(tekst)) return "uitslag";
  if (/\blaatste (minuten|uur|uren|kans)\b|\bnog (maar )?\d+ (minuten|uur)\b/i.test(tekst)) return "herinnering_einde";
  if (/\bherinnering\b|\b(begint|start|beginnen|starten)\b[^.!?\n]{0,20}\bover \d+ (minuten|uur)\b/i.test(tekst)) return "herinnering_start";
  return "aankondiging";
}

export function raadType(tekst: string): "BOTW" | "SOTW" | "DROP" | "" {
  const botw = /\bbotw\b|\bboss of the week\b/i.test(tekst);
  const sotw = /\bsotw\b|\bskill of the week\b/i.test(tekst);
  if (botw !== sotw) return botw ? "BOTW" : "SOTW";
  return !botw && /\bbarrows\b|\bdrop-?event\b/i.test(tekst) ? "DROP" : "";
}

/** Zelfde bericht, los van witruimte en hoofdletters. */
export function berichtSleutel(tekst: string): string {
  return tekst.replace(/\s+/g, " ").trim().toLowerCase();
}

export type ImportRegel = { soort: string; event_type: string; tekst: string };

/** De lijst uit het formulier (JSON), alleen geldige vormen. */
export function leesImport(ruw: string): ImportRegel[] {
  let data: unknown;
  try { data = JSON.parse(ruw); } catch { return []; }
  if (!Array.isArray(data)) return [];
  return data.filter((r): r is Record<string, unknown> => !!r && typeof r === "object").map((r) => ({
    soort: String(r.soort ?? ""), event_type: String(r.event_type ?? ""), tekst: String(r.tekst ?? "").trim(),
  }));
}
