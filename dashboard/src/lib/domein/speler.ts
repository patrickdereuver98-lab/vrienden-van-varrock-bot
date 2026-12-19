// Stats van één speler uit Wise Old Man (/players/:naam) voor de ledenpopup. Puur, getest.

import { combatLevel } from "@/lib/domein/teamindeling";
import { metricLabel } from "@/lib/domein/osrs";

export type SpelerStats = {
  naam: string; combat: number; totaal: number; ehp: number; ehb: number;
  skills: { skill: string; label: string; level: number }[];
  topBosses: { boss: string; label: string; kc: number }[];
  bijgewerkt: string | null;
};

/** In-game volgorde van het skillscherm (kolom voor kolom gelezen als rijen van drie). */
export const SKILL_VOLGORDE = [
  "attack", "hitpoints", "mining", "strength", "agility", "smithing", "defence", "herblore", "fishing",
  "ranged", "thieving", "cooking", "prayer", "crafting", "firemaking", "magic", "fletching", "woodcutting",
  "runecrafting", "slayer", "farming", "construction", "hunter", "sailing",
];

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const getal = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function leesSpeler(json: unknown): SpelerStats | null {
  const speler = obj(json);
  const data = obj(obj(speler.latestSnapshot).data);
  const skills = obj(data.skills);
  if (!Object.keys(skills).length) return null;
  const level = (s: string) => getal(obj(skills[s]).level);
  const lijst = SKILL_VOLGORDE.filter((s) => s in skills).map((s) => ({ skill: s, label: metricLabel(s), level: level(s) }));
  const bosses = Object.entries(obj(data.bosses))
    .map(([boss, v]) => ({ boss, label: metricLabel(boss), kc: getal(obj(v).kills) }))
    .filter((b) => b.kc > 0).sort((a, b) => b.kc - a.kc).slice(0, 5);
  const computed = obj(data.computed);
  return {
    naam: String(speler.displayName ?? speler.username ?? ""),
    combat: getal(speler.combatLevel) || combatLevel({
      attack: level("attack"), strength: level("strength"), defence: level("defence"), hitpoints: level("hitpoints"),
      ranged: level("ranged"), magic: level("magic"), prayer: level("prayer"),
    }),
    totaal: level("overall") || lijst.reduce((s, x) => s + x.level, 0),
    ehp: Math.round(getal(obj(computed.ehp).value) || getal(speler.ehp)),
    ehb: Math.round(getal(obj(computed.ehb).value) || getal(speler.ehb)),
    skills: lijst,
    topBosses: bosses,
    bijgewerkt: typeof speler.updatedAt === "string" ? speler.updatedAt : null,
  };
}
