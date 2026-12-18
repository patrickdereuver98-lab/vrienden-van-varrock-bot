// Eerlijke teamindeling voor de bingo: speelsterkte per lid en een verdeling over de teams.
// Puur rekenwerk, getest. De gegevens komen uit de view lid_stats (skills uit WOM, EHB).

import { normaliseer } from "@/lib/domein/bingo";

export type LidStats = {
  member_id: string; discord_id: string | null; naam: string | null; discord_name: string | null; ehb: number | null;
  totaal: number | null; attack: number | null; strength: number | null; defence: number | null; hitpoints: number | null;
  ranged: number | null; magic: number | null; prayer: number | null;
};
export type Niveau = "beginner" | "midgame" | "endgame";
export type Kandidaat = {
  discord_id: string; naam: string; discord_name: string | null;
  combat: number; totaal: number; ehb: number; score: number; niveau: Niveau;
};

export const NIVEAUS: { niveau: Niveau; label: string; vanaf: number }[] = [
  { niveau: "endgame", label: "Endgame", vanaf: 75 },
  { niveau: "midgame", label: "Midgame", vanaf: 50 },
  { niveau: "beginner", label: "Beginner", vanaf: 0 },
];
export const MAX_TOTAAL = 2277;
export const EHB_PLAFOND = 600;

/** Officiële OSRS-formule. Onbekende levels tellen als 1 (hitpoints als 10). */
export function combatLevel(s: Partial<Pick<LidStats, "attack" | "strength" | "defence" | "hitpoints" | "ranged" | "magic" | "prayer">>): number {
  const l = (v: number | null | undefined, standaard = 1) => (v && v > 0 ? v : standaard);
  const basis = 0.25 * (l(s.defence) + l(s.hitpoints, 10) + Math.floor(l(s.prayer) / 2));
  const melee = 0.325 * (l(s.attack) + l(s.strength));
  const range = 0.325 * Math.floor(l(s.ranged) * 1.5);
  const mage = 0.325 * Math.floor(l(s.magic) * 1.5);
  return Math.floor(basis + Math.max(melee, range, mage));
}

/**
 * Speelsterkte 0–100: 35% combat, 30% totaal level, 35% EHB (efficient hours bossed, tot 600 uur).
 * EHB weegt zwaar omdat een PvM-bingo vooral om bossen draait.
 */
export function speelsterkte(combat: number, totaal: number, ehb: number): number {
  const c = Math.min(1, Math.max(0, (combat - 3) / (126 - 3)));
  const t = Math.min(1, Math.max(0, (totaal - 32) / (MAX_TOTAAL - 32)));
  const e = Math.min(1, Math.max(0, ehb / EHB_PLAFOND));
  return Math.round((35 * c + 30 * t + 35 * e) * 10) / 10;
}

export function niveauVan(score: number): Niveau {
  return NIVEAUS.find((n) => score >= n.vanaf)!.niveau;
}

/** Leden die in een team kunnen: actief en met Discord gekoppeld (de bot herkent ze op Discord-ID). */
export function kandidaten(rijen: LidStats[]): Kandidaat[] {
  return rijen.filter((r) => r.discord_id).map((r) => {
    const combat = combatLevel(r);
    const totaal = r.totaal ?? 0;
    const ehb = Number(r.ehb ?? 0);
    const score = speelsterkte(combat, totaal, ehb);
    return {
      discord_id: r.discord_id!, naam: r.naam || r.discord_name || r.discord_id!, discord_name: r.discord_name,
      combat, totaal, ehb: Math.round(ehb), score, niveau: niveauVan(score),
    };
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
export function verdeel(deelnemers: Kandidaat[], aantal: number): Kandidaat[][] {
  const teams: Kandidaat[][] = Array.from({ length: Math.max(1, aantal) }, () => []);
  const sterkte = (t: Kandidaat[]) => t.reduce((s, k) => s + k.score, 0);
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

export function samenvatting(team: Kandidaat[]): TeamSamenvatting {
  const per: Record<Niveau, number> = { beginner: 0, midgame: 0, endgame: 0 };
  for (const k of team) per[k.niveau]++;
  const gemiddeld = team.length ? Math.round(team.reduce((s, k) => s + k.score, 0) / team.length) : 0;
  return { aantal: team.length, per, gemiddeld };
}
