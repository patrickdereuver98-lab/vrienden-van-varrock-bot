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
