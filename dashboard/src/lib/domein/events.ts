import { leesGp } from "./drop";
import { BOSSES, SKILLS, formatteerGetal, metricLabel } from "./osrs";

/** LOS = los event met een eigen naam; de boss of skill is daar optioneel (geen = geen stand en geen uitslag). */
export type EventType = "BOTW" | "SOTW" | "LOS";
export const EVENT_TYPES: readonly EventType[] = ["BOTW", "SOTW", "LOS"];

export const SOORT_LABELS: Record<string, string> = {
  LOS: "Eigen event", BOTW: "Boss of the Week", SOTW: "Skill of the Week", DROP: "Drop-event",
};
/** Alle soorten als filterkeuze. */
export const SOORT_OPTIES = Object.entries(SOORT_LABELS).map(([waarde, label]) => ({ waarde, label }));

/** Kort label voor een badge. */
export const soortKort = (type: string) => (type === "LOS" ? "EVENT" : type);

/** "[BOTW] Zulrah-week"; een los event heet precies zoals staff het noemt. Zelfde als met_soort in de bot. */
export const metSoort = (type: string, titel: string) => (type === "LOS" ? titel : `[${type}] ${titel}`);
export const MAX_DUUR_DAGEN = 31;

/** Zelfde regels als valideer_event in de bot. Geeft een foutmelding of null. */
export function valideerEvent(
  type: string, titel: string, metric: string, start: Date, eind: Date, nu: Date = new Date(),
): string | null {
  if (!titel.trim()) return "Geef het event een titel.";
  if (titel.trim().length > 90) return "De titel mag maximaal 90 tekens zijn.";
  if (!EVENT_TYPES.includes(type as EventType)) return `Onbekend eventtype '${type}'. Kies BOTW, SOTW of een los event.`;
  if (type === "BOTW" && !BOSSES.includes(metric)) return `'${metric}' is geen boss die Wise Old Man bijhoudt.`;
  if (type === "SOTW" && !SKILLS.includes(metric)) return `'${metric}' is geen skill.`;
  if (type === "LOS" && metric && !BOSSES.includes(metric) && !SKILLS.includes(metric)) {
    return `'${metric}' is geen boss of skill die Wise Old Man bijhoudt.`;
  }
  if (eind <= start) return "De eindtijd moet na de starttijd liggen.";
  if (eind <= nu) return "Dit event zou al voorbij zijn. Kies een eindtijd in de toekomst.";
  // Een uur speling: over de wintertijd heen duren 31 dagen een uur langer.
  if (eind.getTime() - start.getTime() > MAX_DUUR_DAGEN * 86_400_000 + 3_600_000) return "Een event mag maximaal 31 dagen duren.";
  return null;
}

/** Een los event met prijzen maar zonder KC of XP: de bot kan geen winnaar bepalen, dus staff vult hem in. */
export const staffKiestWinnaar = (e: { type: string; metric: string; prijzen: unknown }) =>
  e.type === "LOS" && !e.metric && prijzenUit(e.prijzen).length > 0;

/** "12 kc", of niets als er geen score is (winnaar gekozen door staff). */
export const scoreTekst = (type: string, metric: string, score: number) =>
  (type === "LOS" && !metric ? "—" : `${formatteerGetal(score)} ${eenheid(type, metric)}`);

export const MAX_LOCATIE = 120;

export const STATUS_LABELS: Record<string, string> = {
  gepland: "Gepland", actief: "Loopt", uitslag: "Uitslag volgt", afgelopen: "Afgelopen", annuleren: "Wordt geannuleerd", geannuleerd: "Geannuleerd",
};

type EventTijden = { type: string; metric: string; status: string; starts_at: string; ends_at: string };

/**
 * Hoe staat het event er nu echt voor? De bot werkt `status` pas bij in zijn eigen ronde (en helemaal niet als hij
 * offline is of eventmeldingen uit staan), dus voor open events tellen de tijden. "uitslag" = voorbij, uitslag volgt.
 */
const DAG = "(?:maan|dins|woens|donder|vrij|zater|zon)dag";
const MAAND = "(?:jan(?:uari)?|feb(?:ruari)?|maart|mrt|apr(?:il)?|mei|juni?|juli?|aug(?:ustus)?|sept?(?:ember)?|okt(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
// "3-5 spelers", "24/7" en "1/50" zijn geen datum; "op 02-01" en "02-01-2027" wel.
const DATUM_IN_TEKST = new RegExp([
  String.raw`\b\d{1,2}(?:e|ste|de)?[\s-]+${MAAND}\b`, String.raw`\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b`,
  String.raw`(?<=\b(?:op|d\.d\.|${DAG}) )\d{1,2}[-/]\d{1,2}\b`, String.raw`<t:\d+`,
].join("|"), "i");
const RELATIEF = new RegExp(String.raw`\b(?:vandaag|vanavond|overmorgen|(?<!${DAG}\s)morgen)\b`, "i");

/** Een datum of "morgen" in de aankondiging klopt niet meer als het event elke week terugkomt. Geeft het stukje tekst terug. */
export function datumInTekst(tekst: string): string | null {
  return (DATUM_IN_TEKST.exec(tekst) ?? RELATIEF.exec(tekst))?.[0] ?? null;
}

/** Mag dit event elke week terugkomen? Geeft anders de reden. */
export function herhaalProbleem(type: string, start: Date, eind: Date, aankondiging: string, teksten: Record<string, unknown> = {}): { tekst: string; veld: string } | null {
  if (type !== "LOS") return { tekst: "Alleen een eigen event kan elke week terugkomen.", veld: "herhaal" };
  if (eind.getTime() - start.getTime() >= 6 * 86_400_000) return { tekst: "Dit event duurt te lang om elke week terug te komen.", veld: "eind" };
  if (!aankondiging) return { tekst: "Schrijf eerst de aankondiging; die komt elke week terug.", veld: "aankondiging" };
  for (const [soort, tekst] of Object.entries(teksten)) {
    // "Vanavond" klopt daar wel: die berichten komen op de dag zelf.
    const vast = DATUM_IN_TEKST.exec(String(tekst ?? ""))?.[0];
    if (vast) return { tekst: `Dit bericht komt elke week terug, dus "${vast}" klopt volgende week niet meer.`, veld: `tekst_${soort}` };
  }
  const datum = datumInTekst(aankondiging);
  if (datum) return { tekst: `Dezelfde tekst komt elke week terug, dus "${datum}" klopt volgende week niet meer. Noem alleen de dag, bv. "elke vrijdag".`, veld: "aankondiging" };
  return null;
}

/**
 * Loopt er niets en begint er binnen `dagen` dagen ook niets? Een bingo telt mee als hij loopt of een geplande start heeft.
 */
export function nietsGepland(
  events: { status: string; starts_at: string; ends_at: string }[],
  bingos: { status: string; start_op?: string | null }[], nu: Date = new Date(), dagen = 7,
): boolean {
  const grens = nu.getTime() + dagen * 86_400_000;
  return !events.some((e) => e.status !== "geannuleerd" && e.status !== "annuleren" && e.status !== "afgelopen"
      && Date.parse(e.ends_at) > nu.getTime() && Date.parse(e.starts_at) < grens)
    && !bingos.some((b) => b.status === "actief" || (b.status === "concept" && !!b.start_op
      && Date.parse(b.start_op) > nu.getTime() && Date.parse(b.start_op) < grens));
}

export function statusNu(e: EventTijden, nu: Date = new Date()): string {
  if (e.status !== "gepland" && e.status !== "actief") return e.status;
  if (new Date(e.ends_at) <= nu) return e.type === "LOS" && !e.metric ? "afgelopen" : "uitslag";
  return new Date(e.starts_at) <= nu ? "actief" : "gepland";
}

/** Wat er nu loopt (of op de uitslag wacht), eerst wat het eerst eindigt, en wat er daarna begint. */
export function looptEnKomt<E extends EventTijden>(events: E[], nu: Date = new Date()): { loopt: E[]; komt: E[] } {
  const met = (...s: string[]) => events.filter((e) => s.includes(statusNu(e, nu)));
  const op = (k: "starts_at" | "ends_at") => (a: E, b: E) => Date.parse(a[k]) - Date.parse(b[k]);
  return { loopt: met("actief", "uitslag").sort(op("ends_at")), komt: met("gepland").sort(op("starts_at")) };
}

/** Waar een event om draait: de boss of skill, of de soort als er geen metric is. */
export function doelVan(e: { type: string; metric: string }): string {
  if (e.type === "BINGO") return "Bingo";
  return e.type === "DROP" || !e.metric ? SOORT_LABELS[e.type] ?? e.type : metricLabel(e.metric);
}

/** Net zoveel als de bot bij de uitslag ophaalt (MAX_PRIJZEN in event_engine.py). */
export const MAX_PRIJZEN = 50;

/** "10M gp, 5M gp, 2M gp" of één prijs per regel → ["10M gp", "5M gp", "2M gp"] (max 50, elk max 60 tekens). */
export function parsePrijzen(tekst: string): string[] {
  const delen = tekst.split(/[\n,;]/).map((p) => p.trim().slice(0, 60)).filter(Boolean);
  return delen.slice(0, MAX_PRIJZEN);
}

/** Losse prijsvelden: elk veld is één prijs (een komma hoort bij de prijs), lege velden vallen weg. */
export function prijzenUitVelden(velden: string[]): string[] {
  return velden.map((p) => p.trim().slice(0, 60)).filter(Boolean).slice(0, MAX_PRIJZEN);
}

/** Zit er een leeg veld tussen de prijzen? Dan zouden de prijzen erna een plek opschuiven. */
export function legePlekTussen(velden: string[]): boolean {
  return velden.some((p, i) => !p.trim() && velden.slice(i + 1).some((x) => x.trim()));
}

/** Eén regel per plek; vanaf plek 4 samen als de prijs gelijk is ("4 t/m 10"). Houd gelijk met prijs_regels in de bot. */
export function prijsRegels(prijzen: string[]): { plek: string; prijs: string }[] {
  const uit: { plek: string; prijs: string }[] = [];
  for (let i = 0; i < prijzen.length;) {
    let eind = i + 1;
    while (i >= 3 && eind < prijzen.length && prijzen[eind] === prijzen[i]) eind++;
    if (prijzen[i]) uit.push({ plek: eind === i + 1 ? `${i + 1}` : `${i + 1} t/m ${eind}`, prijs: prijzen[i] });
    i = eind;
  }
  return uit;
}

/** Prijzen uit de database (jsonb) als lijst teksten; alles wat geen tekst is valt weg. */
export function prijzenUit(waarde: unknown): string[] {
  if (!Array.isArray(waarde)) return [];
  // Een lege plek ertussen blijft staan (een bingo mag plek 2 overslaan), anders schuift de prijs erna op.
  const prijzen = waarde.map((p) => (typeof p === "string" ? p.trim() : ""));
  while (prijzen.length && !prijzen.at(-1)) prijzen.pop();
  return prijzen;
}

/** SOTW telt XP, BOTW telt kc, een drop-event telt items; bij een los event bepaalt de metric het. */
export function eenheid(type: string, metric = ""): string {
  return type === "BINGO" ? "vakjes" : type === "BOTW" || (type === "LOS" && BOSSES.includes(metric)) ? "kc" : type === "DROP" ? "items" : "XP";
}

export type LiveRegel = { positie: number; rsn: string; gained: number };
export type LiveStand = { regels: LiveRegel[]; deelnemers: number; eind: boolean };

/** Live stand uit de database (door de bot geschreven), robuust tegen ontbrekende velden. */
export function liveStandUit(waarde: unknown): LiveStand | null {
  if (!waarde || typeof waarde !== "object") return null;
  const w = waarde as Partial<LiveStand>;
  const regels = Array.isArray(w.regels)
    ? w.regels.filter((r) => r && typeof r.rsn === "string" && typeof r.gained === "number" && r.gained > 0).slice(0, 10)
    : [];
  return { regels, deelnemers: typeof w.deelnemers === "number" ? w.deelnemers : regels.length, eind: !!w.eind };
}

/** "Live top 4" groeit mee met het aantal leden met voortgang (max 10). */
export function liveKop(aantal: number): string {
  return aantal ? `Live top ${aantal}` : "Live stand";
}

/** "1m", "250k", "1.000.000" of "100" → een getal. Leeg = geen doel, onleesbaar of 0 → null bij `fout`. */
export function leesDoel(invoer: string): { doel: number | null; fout: boolean } {
  const t = invoer.trim().replace(/(\d)\.(?=\d{3}(\D|$))/g, "$1").replace(/\s*(xp|kc)$/i, "");
  if (!t) return { doel: null, fout: false };
  const n = leesGp(t);
  return n && n > 0 ? { doel: n, fout: false } : { doel: null, fout: true };
}
