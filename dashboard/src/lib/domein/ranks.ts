import { plusDagen } from "./tijd";

export type RankTier = {
  name: string;
  sort_order: number;
  min_days: number | null;
  is_auto: boolean;
  is_endpoint: boolean;
  discord_role_id: string | null;
};

export type LidVoorRank = {
  status: string;
  current_rank: string | null;
  joined_clan_at: string | null;
  manual_override: boolean;
};

/** Zelfde als volgende_rankup in de bot: volgende automatische rank en de datum waarop die verdiend is. */
export function volgendeRankup(lid: LidVoorRank, tiers: RankTier[]): { rank: string; datum: string } | null {
  if (lid.status === "verlaten" || lid.manual_override || !lid.joined_clan_at) return null;
  const huidig = tiers.find((t) => t.name === lid.current_rank);
  if (!huidig || !huidig.is_auto || huidig.is_endpoint) return null;
  const volgende = tiers
    .filter((t) => t.is_auto && t.sort_order > huidig.sort_order && t.min_days !== null)
    .sort((a, b) => a.sort_order - b.sort_order)[0];
  if (!volgende) return null;
  return { rank: volgende.name, datum: plusDagen(lid.joined_clan_at.slice(0, 10), volgende.min_days!) };
}

export type LadderWijziging = { naam: string; min_days?: number; discord_role_id: string | null };
export type LadderFout = { veld: string; bericht: string };

/** Veldnamen in het ladderformulier; één formulier voor alle ranks. */
export const ladderVeld = {
  dagen: (naam: string) => `dagen:${naam}`,
  rol: (naam: string) => `rol:${naam}`,
};

/**
 * Leest het ladderformulier en geeft alleen de ranks terug die echt veranderen.
 * `lees(veld)` geeft de ruwe invoer (of null als het veld er niet is). Gooit niet: een fout
 * komt terug met het veld erbij, zodat het formulier daar de focus kan zetten.
 */
export function leesLadder(
  tiers: RankTier[], lees: (veld: string) => string | null, parseRol: (tekst: string) => string | null,
): { wijzigingen: LadderWijziging[] } | { fout: LadderFout } {
  const wijzigingen: LadderWijziging[] = [];
  for (const t of tiers) {
    const rolVeld = ladderVeld.rol(t.name);
    let rol: string | null;
    try {
      rol = parseRol(lees(rolVeld) ?? "");
    } catch (e) {
      return { fout: { veld: rolVeld, bericht: `${t.name}: ${e instanceof Error ? e.message : String(e)}` } };
    }
    const w: LadderWijziging = { naam: t.name, discord_role_id: rol };
    let anders = rol !== (t.discord_role_id ?? null);
    // Dagen alleen voor automatische ranks; eind- en speciale ranks hebben geen tijdsgrens.
    if (t.is_auto) {
      const dagVeld = ladderVeld.dagen(t.name);
      const ruw = (lees(dagVeld) ?? "").trim();
      const dagen = Number(ruw);
      if (!ruw || !Number.isInteger(dagen) || dagen < 0 || dagen > 10000) {
        return { fout: { veld: dagVeld, bericht: `${t.name}: dagen moet een heel getal tussen 0 en 10000 zijn.` } };
      }
      w.min_days = dagen;
      anders ||= dagen !== t.min_days;
    }
    if (anders) wijzigingen.push(w);
  }
  return { wijzigingen };
}
