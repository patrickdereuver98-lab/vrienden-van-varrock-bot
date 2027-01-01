// Eerlijke teamindeling voor de bingo: speelsterkte per lid en een verdeling over de teams.
// Puur rekenwerk, getest. De gegevens komen uit de view lid_stats (skills) en wom_hiscores
// (actuele EHB, EHP en de KC van de bosses op de kaart).

import { normaliseer } from "@/lib/domein/bingo";

export type LidStats = {
  member_id: string; discord_id: string | null; naam: string | null; discord_name: string | null; ehb: number | null;
  totaal: number | null; attack: number | null; strength: number | null; defence: number | null; hitpoints: number | null;
  ranged: number | null; magic: number | null; prayer: number | null; wom_player_id?: number | null;
  niveau_override?: Niveau | null;
};
export type Niveau = "beginner" | "midgame" | "endgame";
export type Kandidaat = {
  member_id: string;
  /** leeg als het lid geen Discord heeft gekoppeld (kan dan niet in een team) */
  discord_id: string; naam: string; discord_name: string | null; wom_player_id: number | null;
  combat: number; totaal: number; ehb: number; ehp: number | null;
  /** boss → KC, alleen voor de bosses op de kaart */
  kc: Record<string, number>;
  score: number;
  /** KC van alle raids samen (null = nog niet opgehaald) */
  raids: number | null;
  /** wat de regels zeggen (met reden), en wat staff zelf heeft ingesteld (wint) */
  berekend: Niveau; reden: string; eigen: Niveau | null; niveau: Niveau;
};
/** metric → (wom_player_id → waarde), zoals uit wom_hiscores. */
export type WomWaarden = Record<string, Record<string, number>>;

export const NIVEAUS: { niveau: Niveau; label: string }[] = [
  { niveau: "endgame", label: "Endgame" },
  { niveau: "midgame", label: "Midgame" },
  { niveau: "beginner", label: "Beginner" },
];
export const MAX_TOTAAL = 2277;
export const EHB_PLAFOND = 600;
export const EHP_PLAFOND = 1500;
/** Weging van de speelsterkte. Ontbreekt een onderdeel (geen EHP, geen bosses op de kaart), dan tellen de rest naar verhouding. */
export const WEGING = { combat: 15, totaal: 15, ehp: 15, ehb: 25, kaart: 30 } as const;

/** Officiële OSRS-formule. Onbekende levels tellen als 1 (hitpoints als 10). */
export function combatLevel(s: Partial<Pick<LidStats, "attack" | "strength" | "defence" | "hitpoints" | "ranged" | "magic" | "prayer">>): number {
  const l = (v: number | null | undefined, standaard = 1) => (v && v > 0 ? v : standaard);
  const basis = 0.25 * (l(s.defence) + l(s.hitpoints, 10) + Math.floor(l(s.prayer) / 2));
  const melee = 0.325 * (l(s.attack) + l(s.strength));
  const range = 0.325 * Math.floor(l(s.ranged) * 1.5);
  const mage = 0.325 * Math.floor(l(s.magic) * 1.5);
  return Math.floor(basis + Math.max(melee, range, mage));
}

const tussen = (x: number) => Math.min(1, Math.max(0, x));

/** 90e percentiel van de waarden boven 0 (minstens `minimum`): wie daar zit, telt als "veel KC". */
export function referentie(waarden: number[], minimum = 25): number {
  const positief = waarden.filter((w) => w > 0).sort((a, b) => a - b);
  if (!positief.length) return minimum;
  return Math.max(minimum, positief[Math.min(positief.length - 1, Math.floor(positief.length * 0.9))]);
}

/**
 * Speelsterkte 0–100 per lid: combat, totaal level, EHP, EHB en de KC op de bosses van de kaart
 * (per boss gedeeld door wat de sterkste 10% van de clan heeft). Zie WEGING.
 */
type Basis = Omit<Kandidaat, "score" | "niveau" | "berekend" | "reden">;
export function berekenScores(lijst: Basis[], bosses: string[]): (Basis & { score: number })[] {
  const refs = Object.fromEntries(bosses.map((b) => [b, referentie(lijst.map((k) => k.kc[b] ?? 0))]));
  const metKaart = bosses.length > 0;
  return lijst.map((k) => {
    const delen: [number, number][] = [
      [WEGING.combat, tussen((k.combat - 3) / 123)],
      [WEGING.totaal, tussen((k.totaal - 32) / (MAX_TOTAAL - 32))],
      [WEGING.ehb, tussen(k.ehb / EHB_PLAFOND)],
    ];
    if (k.ehp !== null) delen.push([WEGING.ehp, tussen(k.ehp / EHP_PLAFOND)]);
    if (metKaart) delen.push([WEGING.kaart, bosses.reduce((s, b) => s + tussen((k.kc[b] ?? 0) / refs[b]), 0) / bosses.length]);
    const gewicht = delen.reduce((s, [w]) => s + w, 0);
    const score = Math.round((delen.reduce((s, [w, v]) => s + w * v, 0) / gewicht) * 1000) / 10;
    return { ...k, score };
  });
}

/** Raids-metrics van Wise Old Man; hun KC samen telt als "raids gedaan". */
export const RAIDS = [
  "chambers_of_xeric", "chambers_of_xeric_challenge_mode", "theatre_of_blood", "theatre_of_blood_hard_mode",
  "tombs_of_amascut", "tombs_of_amascut_expert",
] as const;

/**
 * Vaste grenzen, naar hoe de OSRS-community het indeelt:
 * - Early game: nog aan het opbouwen (questen, basis-combat, eerste bosses).
 * - Midgame: combat rond 100+ (base 70-90 stats), doet GWD, Zulrah, Vorkath, Barrows en slayerbosses.
 * - Endgame: combat 120+ (base 90+), raidt (CoX, ToB, ToA) of bost heel veel.
 */
export const GRENZEN = {
  endgame: { combat: 120, ehb: 250, raids: 50, ehbAltijd: 500 },
  midgame: { combat: 100, combatMetBossen: 90, ehb: 50 },
} as const;

type Meting = { combat: number; ehb: number; raids: number | null };

/** Niveau volgens de vaste grenzen, met de reden in gewone woorden. */
export function niveauVolgensRegels(m: Meting): { niveau: Niveau; reden: string } {
  const g = GRENZEN;
  const raids = m.raids ?? 0;
  if (m.ehb >= g.endgame.ehbAltijd) return { niveau: "endgame", reden: `${m.ehb} EHB (${g.endgame.ehbAltijd}+ is altijd endgame)` };
  if (m.combat >= g.endgame.combat && raids >= g.endgame.raids) {
    return { niveau: "endgame", reden: `combat ${m.combat} en ${raids} raids` };
  }
  if (m.combat >= g.endgame.combat && m.ehb >= g.endgame.ehb) return { niveau: "endgame", reden: `combat ${m.combat} en ${m.ehb} EHB` };
  if (m.combat >= g.midgame.combat) {
    return { niveau: "midgame", reden: m.combat >= g.endgame.combat
      ? `combat ${m.combat}, maar nog weinig raids (${raids}) en EHB (${m.ehb})` : `combat ${m.combat}` };
  }
  if (m.combat >= g.midgame.combatMetBossen && m.ehb >= g.midgame.ehb) return { niveau: "midgame", reden: `combat ${m.combat} en ${m.ehb} EHB` };
  return { niveau: "beginner", reden: `combat ${m.combat}${m.ehb ? `, ${m.ehb} EHB` : ""}` };
}

/**
 * Leden met speelsterkte en niveau. Standaard alleen wie in een team kan: actief en met Discord
 * gekoppeld (de bot herkent ze op Discord-ID). Met `iedereen` ook leden zonder Discord (ledenpagina).
 */
export function kandidaten(rijen: LidStats[], wom: WomWaarden = {}, bosses: string[] = [], iedereen = false): Kandidaat[] {
  const waarde = (metric: string, id: number | null | undefined) =>
    (id != null ? wom[metric]?.[String(id)] : undefined);
  const basis = rijen.filter((r) => iedereen || r.discord_id).map((r) => {
    const id = r.wom_player_id ?? null;
    const ehb = waarde("ehb", id) ?? Number(r.ehb ?? 0);
    return {
      member_id: r.member_id, discord_id: r.discord_id ?? "", eigen: r.niveau_override ?? null,
      naam: r.naam || r.discord_name || r.discord_id || "?", discord_name: r.discord_name,
      wom_player_id: id, combat: combatLevel(r), totaal: r.totaal ?? 0, ehb: Math.round(ehb),
      ehp: waarde("ehp", id) !== undefined ? Math.round(waarde("ehp", id)!) : null,
      kc: Object.fromEntries(bosses.map((b) => [b, Math.round(waarde(b, id) ?? 0)])),
      raids: RAIDS.some((r) => wom[r]) ? RAIDS.reduce((som, r) => som + (waarde(r, id) ?? 0), 0) : null,
    };
  });
  const kaart = bosses.filter((b) => wom[b] && Object.keys(wom[b]).length);
  return berekenScores(basis, kaart).map((k) => {
    const { niveau: berekend, reden } = niveauVolgensRegels(k);
    return { ...k, berekend, reden, niveau: k.eigen ?? berekend };
  }).sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
}

/** Zoekt leden op RSN of Discord-naam (spaties, _ en - tellen gelijk). */
export function zoekLeden(alle: Kandidaat[], zoek: string, max = 8): Kandidaat[] {
  const q = normaliseer(zoek);
  if (!q) return [];
  const treffers = alle.filter((k) => normaliseer(k.naam).includes(q) || normaliseer(k.discord_name ?? "").includes(q));
  return treffers.sort((a, b) => Number(!normaliseer(a.naam).startsWith(q)) - Number(!normaliseer(b.naam).startsWith(q))
    || a.naam.localeCompare(b.naam, "nl")).slice(0, max);
}

/** Een geplakte lijst namen (regels of komma's) → gevonden leden en namen die niet te vinden zijn. */
export function leesNamenlijst(alle: Kandidaat[], tekst: string): { gevonden: Kandidaat[]; onbekend: string[] } {
  const per = new Map<string, Kandidaat>();
  for (const k of alle) {
    per.set(normaliseer(k.naam), k);
    if (k.discord_name && !per.has(normaliseer(k.discord_name))) per.set(normaliseer(k.discord_name), k);
  }
  const gevonden = new Map<string, Kandidaat>();
  const onbekend: string[] = [];
  for (const regel of tekst.split(/[\n,;]+/).map((n) => n.trim()).filter(Boolean)) {
    // Eerst de hele regel: een naam mag met een cijfer beginnen ("1Chris"). Pas daarna een nummering of streepje eraf.
    const kaal = regel.replace(/^(?:\d+[.)]\s*|[-*•]\s*)?@?\s*/, "").trim();
    // "1 Chris" of "12: Chris", zoals uit een spreadsheet: alleen als er zo wel iemand gevonden wordt.
    const ruim = regel.replace(/^[\s@\-*•\d.):]+/, "").trim();
    const naam = [regel, kaal, ruim].find((n) => n && per.has(normaliseer(n))) ?? (kaal || regel);
    const k = per.get(normaliseer(naam));
    if (k) gevonden.set(k.discord_id, k); else onbekend.push(naam);
  }
  return { gevonden: [...gevonden.values()], onbekend };
}

/**
 * Verdeelt de deelnemers over `aantal` teams. Sterkste eerst; elk lid gaat naar het team met
 * de minste spelers van zijn niveau, dan het kleinste team, dan de laagste totale sterkte.
 * Zo krijgt elk team evenveel beginners, midgamers en endgamers (±1) en ongeveer dezelfde sterkte.
 */
export function verdeel<T extends { score: number; niveau: Niveau; naam: string }>(deelnemers: T[], aantal: number): T[][] {
  const teams: T[][] = Array.from({ length: Math.max(1, aantal) }, () => []);
  const sterkte = (t: T[]) => t.reduce((s, k) => s + k.score, 0);
  const volgorde = [...deelnemers].sort((a, b) => b.score - a.score || a.naam.localeCompare(b.naam, "nl"));
  for (const k of volgorde) {
    let beste = 0;
    for (let i = 1; i < teams.length; i++) {
      const [a, b] = [teams[i], teams[beste]];
      const verschil = a.filter((x) => x.niveau === k.niveau).length - b.filter((x) => x.niveau === k.niveau).length
        || a.length - b.length || sterkte(a) - sterkte(b);
      if (verschil < 0) beste = i;
    }
    teams[beste].push(k);
  }
  return teams;
}

export type TeamSamenvatting = { aantal: number; per: Record<Niveau, number>; gemiddeld: number };

export function samenvatting(team: { niveau: Niveau; score: number }[]): TeamSamenvatting {
  const per: Record<Niveau, number> = { beginner: 0, midgame: 0, endgame: 0 };
  for (const k of team) per[k.niveau]++;
  const gemiddeld = team.length ? Math.round(team.reduce((s, k) => s + k.score, 0) / team.length) : 0;
  return { aantal: team.length, per, gemiddeld };
}

/**
 * Welke bosses horen bij deze kaart? Een boss telt als een tegel een item noemt uit zijn
 * (opgehaalde) droptabel, of de naam van de boss zelf. `droptabellen` = wikipagina → itemnamen.
 */
export function bossesOpKaart(tegelItems: string[], droptabellen: Record<string, string[]>,
  bosses: { sleutel: string; label: string; pagina: string }[]): string[] {
  const items = new Set(tegelItems.map(normaliseer));
  const tekst = ` ${tegelItems.map(normaliseer).join(" | ")} `;
  const uit = new Set<string>();
  for (const b of bosses) {
    const drops = droptabellen[b.pagina] ?? [];
    if (drops.some((d) => items.has(normaliseer(d)))) uit.add(b.sleutel);
    else if (normaliseer(b.label).length > 3 && tekst.includes(` ${normaliseer(b.label)} `)) uit.add(b.sleutel);
  }
  return [...uit];
}

// ------------------------------------------------------------------ teams samenstellen
export const MIN_TEAMS = 1;
export const MAX_TEAMS = 10;
export const TEAMNAAM_MAX = 40;
/** Namen die een nieuw team vanzelf krijgt; staff kan ze aanpassen. */
const TEAMNAMEN = ["Saradomin", "Zamorak", "Guthix", "Armadyl", "Bandos", "Zaros", "Seren", "Xeric", "Ranul", "Ralos"];
/** Zo heet het team dat een nieuwe bingo vanzelf krijgt; bij meer teams krijgt het een echte naam. */
export const STANDAARDTEAM = "Clan";

/** `aantal` teamnamen die nog niet in `bezet` zitten. */
export function teamNamen(aantal: number, bezet: string[] = []): string[] {
  const weg = new Set(bezet.map(normaliseer));
  const vrij = TEAMNAMEN.filter((n) => !weg.has(normaliseer(n)));
  for (let nr = 1; vrij.length < aantal; nr++) if (!weg.has(`team ${nr}`)) vrij.push(`Team ${nr}`);
  return vrij.slice(0, aantal);
}

export type TeamConcept = { sleutel: string; id: string | null; naam: string; rol_id: string | null; vast: boolean };

/**
 * Breng de lijst op `aantal` teams. Bestaande teams houden hun id en naam; er vallen alleen teams af die niet
 * `vast` zijn (geen kanalen en geen afgevinkte vakjes). Er kunnen dus meer teams overblijven dan gevraagd.
 */
export function zetAantalTeams(teams: TeamConcept[], aantal: number, nieuweSleutel: () => string): TeamConcept[] {
  let over = Math.max(0, teams.length - aantal);
  const blijft = [...teams].reverse().filter((t) => t.vast || over-- <= 0).reverse();
  const hernoem = (t: TeamConcept) => aantal > 1 && !t.vast && t.naam === STANDAARDTEAM;
  const namen = teamNamen(aantal, blijft.filter((t) => !hernoem(t)).map((t) => t.naam));
  const uit = blijft.map((t) => (hernoem(t) ? { ...t, naam: namen.shift()! } : t));
  while (uit.length < aantal) uit.push({ sleutel: nieuweSleutel(), id: null, naam: namen.shift()!, rol_id: null, vast: false });
  return uit;
}

export type TeamInvoer = { id: string | null; naam: string; rol_id: string | null; leden: string[] };

/** Controleert wat het formulier stuurt: namen, dubbele leden en teams die niet (meer) bestaan. */
export function leesTeams(json: string, bestaand: string[]): { teams: TeamInvoer[] } | { fout: string } {
  let ruw: unknown;
  try { ruw = JSON.parse(json); } catch { ruw = null; }
  if (!Array.isArray(ruw)) return { fout: "De indeling is niet goed doorgekomen. Probeer het opnieuw." };
  if (ruw.length < MIN_TEAMS || ruw.length > MAX_TEAMS) return { fout: `Kies ${MIN_TEAMS} tot ${MAX_TEAMS} teams.` };
  const namen = new Set<string>(); const ids = new Set<string>(); const leden = new Set<string>();
  const rollen = new Set<string>();
  const teams: TeamInvoer[] = [];
  for (const t of ruw as Partial<TeamInvoer>[]) {
    const naam = typeof t?.naam === "string" ? t.naam.trim() : "";
    if (!naam) return { fout: "Geef elk team een naam." };
    if (naam.length > TEAMNAAM_MAX) return { fout: `Een teamnaam mag maximaal ${TEAMNAAM_MAX} tekens zijn.` };
    if (namen.has(naam.toLowerCase())) return { fout: `Er zijn twee teams met de naam ${naam}.` };
    namen.add(naam.toLowerCase());
    const id = t.id ?? null;
    if (id !== null && (!bestaand.includes(id) || ids.has(id))) return { fout: "Een van de teams bestaat niet meer. Ververs de pagina." };
    if (id) ids.add(id);
    const rol = t.rol_id || null;
    if (rol && !/^\d{17,20}$/.test(rol)) return { fout: `De Discord-rol van ${naam} klopt niet (17 tot 20 cijfers).` };
    if (rol && rollen.has(rol)) return { fout: `Team ${naam} heeft dezelfde Discord-rol als een ander team. Kies per team een eigen rol.` };
    if (rol) rollen.add(rol);
    if (!Array.isArray(t.leden)) return { fout: "De indeling is niet goed doorgekomen. Probeer het opnieuw." };
    for (const lid of t.leden) {
      if (typeof lid !== "string" || !/^\d{17,20}$/.test(lid)) return { fout: "Ongeldig Discord-ID in de indeling." };
      if (leden.has(lid)) return { fout: "Iemand staat in twee teams." };
      leden.add(lid);
    }
    teams.push({ id, naam, rol_id: rol, leden: t.leden });
  }
  return { teams };
}

/** Vaste schrijfwijze van een indeling, om te zien of iemand hem intussen aanpaste. Volgorde telt niet. */
export function teamsAfdruk(teams: { id: string; naam: string; rol_id: string | null; leden: string[] }[]): string {
  return JSON.stringify(teams.map((t) => [t.id, t.naam, t.rol_id ?? "", ...[...t.leden].sort()])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}
