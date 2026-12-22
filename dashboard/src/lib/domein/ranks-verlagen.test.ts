import { describe, expect, it } from "vitest";

import { naVerlaging, volgendeRankup, type RankTier } from "./ranks";

const tier = (name: string, sort_order: number, min_days: number | null): RankTier =>
  ({ name, sort_order, min_days, is_auto: min_days !== null, is_endpoint: min_days === null, discord_role_id: null });
const tiers = [tier("Protector", 10, 0), tier("Bulwark", 20, 30), tier("Justiciar", 30, 90), tier("Captain", 170, null)];

describe("rank-up na een achterstand", () => {
  it("toont de hoogste verdiende rank, net als de bot", () => {
    const lid = { status: "actief", current_rank: "Protector", joined_clan_at: "2026-01-01", manual_override: false };
    expect(volgendeRankup(lid, tiers, "2026-12-01")).toEqual({ rank: "Justiciar", datum: "2026-04-01" });
  });
});

describe("meldingen na een verlaging", () => {
  it("wist wat nog niet verdiend is en houdt verdiende ranks bezet", () => {
    expect(naVerlaging("x", tiers, "Protector", 40)).toEqual({
      wissen: ["rank_up:x:Justiciar", "rank_up:x:Captain"], bezet: ["rank_up:x:Bulwark"],
    });
    expect(naVerlaging("x", tiers, "onbekend", 40)).toEqual({ wissen: [], bezet: [] });
  });
});
