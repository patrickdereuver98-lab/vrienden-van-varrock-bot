// OSRS Wiki: itemlijst, droptabellen en iconen voor de bingo-editor. Puur rekenwerk, getest.
// Het ophalen zelf staat in lib/acties-wiki.ts; de bot gebruikt dezelfde icoon-conventie
// (src/services/wiki_iconen.py).

import osrs from "@/lib/gedeeld/osrs.json";
import { metricLabel } from "@/lib/domein/osrs";

export const WIKI = "https://oldschool.runescape.wiki";
export const MAPPING_URL = "https://prices.runescape.wiki/api/v1/osrs/mapping";

export type WikiItem = { naam: string; item_id: number | null; icoon: string | null; members: boolean | null; bron: "ge" | "drop" };
export type Drop = { naam: string; zeldzaamheid: string; kans: number | null; uniek: boolean };

/** Tekens die in de tegel-schrijfwijze iets betekenen (zie parseTegel); zulke items zijn onbruikbaar als tegel. */
const SPECIAAL = /[+/;|#:]/;

/** Wiki-conventie: 'twisted bow' → 'Twisted bow.png' (gelijk aan wiki_bestandsnaam() in de bot). */
export function bestandVoor(naam: string): string {
  const schoon = naam.trim().replace(/\s+/g, " ");
  return schoon ? `${schoon[0].toUpperCase()}${schoon.slice(1)}.png` : "";
}

/** 'Abyssal whip.png' → volledige link naar het plaatje op de wiki. */
export function icoonUrl(bestand: string | null | undefined): string | null {
  if (!bestand) return null;
  return `${WIKI}/images/${encodeURIComponent(bestand.trim().replace(/ /g, "_"))}`;
}

export function wikiLink(pagina: string): string {
  return `${WIKI}/w/${encodeURIComponent(pagina.trim().replace(/ /g, "_"))}`;
}

const WIKI_PAGINA: Readonly<Record<string, string>> = osrs.wiki;

/** WOM-boss → paginatitel op de wiki ('kreearra' → "Kree'arra"). Een vrije titel blijft zoals hij is. */
export function wikiPagina(boss: string): string {
  const sleutel = boss.trim();
  if (WIKI_PAGINA[sleutel]) return WIKI_PAGINA[sleutel];
  if (/^[a-z0-9_]+$/.test(sleutel) && osrs.bosses.includes(sleutel)) return metricLabel(sleutel);
  // Weergavenaam uit de lijst ('Chambers of Xeric (CM)') → de juiste wikipagina.
  const gevonden = osrs.bosses.find((b) => metricLabel(b).toLowerCase() === sleutel.toLowerCase());
  return gevonden ? wikiPagina(gevonden) : sleutel;
}

/** De mapping van prices.runescape.wiki → items (dubbele namen en namen met tegeltekens vallen af). */
export function leesMapping(json: unknown): WikiItem[] {
  if (!Array.isArray(json)) return [];
  const uit = new Map<string, WikiItem>();
  for (const r of json) {
    if (!r || typeof r !== "object") continue;
    const { id, name, icon, members } = r as Record<string, unknown>;
    if (typeof name !== "string") continue;
    const naam = name.trim().slice(0, 80);
    if (!naam || SPECIAAL.test(naam) || uit.has(naam.toLowerCase())) continue;
    uit.set(naam.toLowerCase(), {
      naam,
      item_id: typeof id === "number" ? id : null,
      icoon: typeof icon === "string" && icon.trim() ? icon.trim() : bestandVoor(naam),
      members: typeof members === "boolean" ? members : null,
      bron: "ge",
    });
  }
  return [...uit.values()];
}

const WOORDKANS: Record<string, number> = {
  always: 1, common: 1 / 8, uncommon: 1 / 32, rare: 1 / 128, "very rare": 1 / 512,
};

/** '1/1,024' → 0.000977, '2/128' → 0.0156, 'Always' → 1. Onbekend → null. */
export function kans(zeldzaamheid: string): number | null {
  const t = zeldzaamheid.replace(/<[^>]*>/g, " ").replace(/,/g, "").replace(/~|≈/g, "").trim().toLowerCase();
  const breuk = t.match(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (breuk) {
    const [teller, noemer] = [Number(breuk[1]), Number(breuk[2])];
    return noemer > 0 ? Math.min(1, teller / noemer) : null;
  }
  for (const [woord, k] of Object.entries(WOORDKANS).sort((a, b) => b[0].length - a[0].length)) {
    if (t.startsWith(woord)) return k;
  }
  return null;
}

/** Een drop is "uniek" (relevant voor een bingo) bij 1/100 of zeldzamer, of als het een pet is. */
export const UNIEK_GRENS = 1 / 100;
export function isUniek(naam: string, k: number | null, zeldzaamheid = ""): boolean {
  if (/^pet\b|\bpet$/i.test(naam)) return true;
  if (k !== null) return k <= UNIEK_GRENS;
  return /very rare|^rare/i.test(zeldzaamheid);
}

/** Splitst 'a|b={{x|y}}|c' op | buiten geneste {{ }} en [[ ]]. */
function splitsParameters(binnen: string): string[] {
  const delen: string[] = [];
  let diepte = 0, huidig = "";
  for (let i = 0; i < binnen.length; i++) {
    const twee = binnen.slice(i, i + 2);
    if (twee === "{{" || twee === "[[") { diepte++; huidig += twee; i++; continue; }
    if ((twee === "}}" || twee === "]]") && diepte > 0) { diepte--; huidig += twee; i++; continue; }
    if (binnen[i] === "|" && diepte === 0) { delen.push(huidig); huidig = ""; continue; }
    huidig += binnen[i];
  }
  delen.push(huidig);
  return delen;
}

/** Haalt de inhoud van alle {{DropsLine|…}} uit wikitext (met geneste sjablonen erin). */
function dropsRegels(wikitext: string): string[] {
  const uit: string[] = [];
  const re = /\{\{\s*DropsLine\s*\|/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(wikitext))) {
    let diepte = 1, i = m.index + m[0].length;
    const start = i;
    while (i < wikitext.length && diepte > 0) {
      if (wikitext.startsWith("{{", i)) { diepte++; i += 2; }
      else if (wikitext.startsWith("}}", i)) { diepte--; i += 2; }
      else i++;
    }
    if (diepte === 0) uit.push(wikitext.slice(start, i - 2));
    re.lastIndex = i;
  }
  return uit;
}

const schoonWaarde = (w: string) => w
  .replace(/<ref[^>]*\/>/gi, "").replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
  .replace(/\{\{[^{}]*\}\}/g, "").replace(/<[^>]+>/g, "").trim();

/**
 * Alle drops van een wikipagina (uit {{DropsLine}}), zonder dubbele: per item telt de beste kans.
 * Gesorteerd: uniques eerst, daarna van zeldzaam naar gewoon.
 */
export function leesDrops(wikitext: string): Drop[] {
  const per = new Map<string, Drop>();
  for (const regel of dropsRegels(wikitext)) {
    const p: Record<string, string> = {};
    for (const deel of splitsParameters(regel)) {
      const is = deel.indexOf("=");
      if (is > 0) p[deel.slice(0, is).trim().toLowerCase()] = deel.slice(is + 1);
    }
    const naam = schoonWaarde(p.name ?? "").replace(/\s+/g, " ").slice(0, 80);
    if (!naam || SPECIAAL.test(naam) || /^nothing$/i.test(naam)) continue;
    const zeldzaamheid = schoonWaarde(p.rarity ?? "");
    const k = kans(zeldzaamheid);
    const oud = per.get(naam.toLowerCase());
    if (oud && (oud.kans ?? 0) >= (k ?? 0)) continue;
    per.set(naam.toLowerCase(), { naam, zeldzaamheid, kans: k, uniek: isUniek(naam, k, zeldzaamheid) });
  }
  return [...per.values()].sort((a, b) => Number(b.uniek) - Number(a.uniek) || (a.kans ?? 1) - (b.kans ?? 1)
    || a.naam.localeCompare(b.naam));
}

/** Zoekresultaten ordenen: exacte naam, dan begint-met, dan woord-begint-met, dan de rest; korter eerst. */
export function rangschik<T extends { naam: string }>(items: T[], zoek: string, max = 20): T[] {
  const q = zoek.trim().toLowerCase();
  const score = (naam: string) => {
    const n = naam.toLowerCase();
    if (n === q) return 0;
    if (n.startsWith(q)) return 1;
    if (n.split(/[\s(-]+/).some((w) => w.startsWith(q))) return 2;
    return 3;
  };
  return [...items].sort((a, b) => score(a.naam) - score(b.naam) || a.naam.length - b.naam.length
    || a.naam.localeCompare(b.naam)).slice(0, max);
}

/** Maakt van een zoekterm iets veiligs voor een ilike-patroon. */
export function zoekPatroon(zoek: string): string | null {
  const q = zoek.replace(/[%_\\,()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return q.length >= 2 ? `%${q.replace(/ /g, "%")}%` : null;
}

export type Samenvoegen = "los" | "een" | "alle";

/** Gekozen items → tegelregels (zonder nummer) in de schrijfwijze van parseTegel. */
export function tegelRegels(namen: string[], soort: Samenvoegen, aantal = 1, titel = ""): string[] {
  const schoon = [...new Set(namen.map((n) => n.trim()).filter((n) => n && !SPECIAAL.test(n)))];
  if (!schoon.length) return [];
  const voor = aantal > 1 ? `${Math.min(1000, Math.floor(aantal))}x ` : "";
  if (soort === "los" || schoon.length === 1) {
    const regels = schoon.map((n) => `${voor}${n}`);
    return soort !== "los" && titel.trim() ? [`${titel.trim().replace(/[:#]/g, "")}: ${regels[0]}`] : regels;
  }
  const kop = titel.trim() ? `${titel.trim().replace(/[:#]/g, "")}: ` : "";
  return [`${kop}${voor}${schoon.join(soort === "een" ? " / " : " + ")}`];
}

/**
 * Voegt tegelregels toe aan de tekst van de tegel-editor, op de eerste vrije plekken.
 * Genummerde (of lege) tekst → nieuwe regels krijgen het eerste vrije nummer; tekst zonder
 * nummers → regels gaan er gewoon onder. Wat niet meer past, komt in `over`.
 */
export function voegTegelsToe(tekst: string, regels: string[], grootte: number): { tekst: string; plekken: number[]; over: string[] } {
  const bestaand = tekst.split(/\r?\n/).filter((r) => r.trim() && !r.trim().startsWith("#"));
  const nummers = bestaand.map((r) => r.trim().match(/^(\d{1,2})\s*[.):-]/)?.[1]).map((n) => (n ? Number(n) : null));
  const nodig = grootte * grootte;
  const basis = tekst.replace(/\s+$/, "");
  const zonderNummers = bestaand.length > 0 && nummers.every((n) => n === null);
  if (zonderNummers) {
    const ruimte = Math.max(0, nodig - bestaand.length);
    const erbij = regels.slice(0, ruimte);
    const plekken = erbij.map((_, i) => bestaand.length + i + 1);
    return { tekst: [basis, ...erbij].filter(Boolean).join("\n"), plekken, over: regels.slice(ruimte) };
  }
  const bezet = new Set(nummers.filter((n): n is number => n !== null));
  const vrij = Array.from({ length: nodig }, (_, i) => i + 1).filter((n) => !bezet.has(n));
  const erbij = regels.slice(0, vrij.length).map((r, i) => ({ nummer: vrij[i], regel: `${vrij[i]}. ${r}` }));
  const alle = [...bestaand.map((r, i) => ({ nummer: nummers[i] ?? 0, regel: r.trim() })), ...erbij]
    .sort((a, b) => a.nummer - b.nummer);
  // Commentaarregels uit de oude tekst gaan bovenaan mee, zodat er niets verdwijnt.
  const commentaar = tekst.split(/\r?\n/).filter((r) => r.trim().startsWith("#")).map((r) => r.trim());
  return {
    tekst: [...commentaar, ...alle.map((a) => a.regel)].join("\n"),
    plekken: erbij.map((e) => e.nummer),
    over: regels.slice(vrij.length),
  };
}
