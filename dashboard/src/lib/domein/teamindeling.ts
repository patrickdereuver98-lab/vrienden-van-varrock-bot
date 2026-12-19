// Eerlijke teamindeling voor de bingo: speelsterkte per lid en een verdeling over de teams.
// Puur rekenwerk, getest. De gegevens komen uit de view lid_stats (skills) en wom_hiscores
// (actuele EHB, EHP en de KC van de bosses op de kaart).

import { normaliseer } from "@/lib/domein/bingo";

export type LidStats = {
  member_id: string; discord_id: string | null; naam: string | null; discord_name: string | null; ehb: number | null;
  totaal: number | null; attack: number | null; strength: number | null; defence: number | null; hitpoints: number | null;
  ranged: number | null; magic: number | null; prayer: number | null; wom_player_id?: number | null;
};
export type Niveau = "beginner" | "midgame" | "endgame";
export type Kandidaat = {
  discord_id: string; naam: string; discord_name: string | null; wom_player_id: number | null;
  combat: number; totaal: number; ehb: number; ehp: number | null;
  /** boss → KC, alleen voor de bosses op de kaart */
  kc: Record<string, number>;
  score: number; niveau: Niveau;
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
export function berekenScores(lijst: Omit<Kandidaat, "score" | "niveau">[], bosses: string[]): Omit<Kandidaat, "niveau">[] {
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

/**
 * Niveau ten opzichte van de groep: sterkste 30% endgame, zwakste 30% beginner, de rest midgame.
 * Zo heeft elke bingo drie bruikbare groepen, ook in een clan waar bijna iedereen hoog level is.
 */
export function geefNiveaus<T extends { score: number; discord_id: string }>(lijst: T[]): (T & { niveau: Niveau })[] {
  const volgorde = [...lijst].sort((a, b) => b.score - a.score);
  const n = volgorde.length;
  const plek = new Map(volgorde.map((k, i) => [k.discord_id, i]));
  return lijst.map((k) => {
    const i = plek.get(k.discord_id)!;
    const niveau: Niveau = i < Math.round(n * 0.3) ? "endgame" : i >= n - Math.round(n * 0.3) ? "beginner" : "midgame";
    return { ...k, niveau };
  });
}

/** Leden die in een team kunnen: actief en met Discord gekoppeld (de bot herkent ze op Discord-ID). */
export function kandidaten(rijen: LidStats[], wom: WomWaarden = {}, bosses: string[] = []): Kandidaat[] {
  const waarde = (metric: string, id: number | null | undefined) =>
    (id != null ? wom[metric]?.[String(id)] : undefined);
  const basis = rijen.filter((r) => r.discord_id).map((r) => {
    const id = r.wom_player_id ?? null;
    const ehb = waarde("ehb", id) ?? Number(r.ehb ?? 0);
    return {
      discord_id: r.discord_id!, naam: r.naam || r.discord_name || r.discord_id!, discord_name: r.discord_name,
      wom_player_id: id, combat: combatLevel(r), totaal: r.totaal ?? 0, ehb: Math.round(ehb),
      ehp: waarde("ehp", id) !== undefined ? Math.round(waarde("ehp", id)!) : null,
      kc: Object.fromEntries(bosses.map((b) => [b, Math.round(waarde(b, id) ?? 0)])),
    };
  });
  const kaart = bosses.filter((b) => wom[b] && Object.keys(wom[b]).length);
  return geefNiveaus(berekenScores(basis, kaart)).sort((a, b) => a.naam.localeCompare(b.naam, "nl"));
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
  for (const naam of tekst.split(/[\n,;]+/).map((n) => n.replace(/^[\s@\-*•\d.)]+/, "").trim()).filter(Boolean)) {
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
