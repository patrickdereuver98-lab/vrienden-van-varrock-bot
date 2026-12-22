import { describe, expect, it } from "vitest";

import { parseDiscordId } from "./instellingen";
import { leesLadder, type RankTier } from "./ranks";

const tiers: RankTier[] = [
  { name: "Bulwark", sort_order: 20, min_days: 30, is_auto: true, is_endpoint: false, discord_role_id: null },
  { name: "Owner", sort_order: 200, min_days: null, is_auto: false, is_endpoint: true, discord_role_id: "123456789012345678" },
];

describe("leesLadder", () => {
  it("geeft alleen ranks terug die veranderen", () => {
    const v: Record<string, string> = { "dagen:Bulwark": "45", "rol:Bulwark": "", "rol:Owner": "123456789012345678" };
    expect(leesLadder(tiers, (k) => v[k] ?? null, parseDiscordId)).toEqual({
      wijzigingen: [{ naam: "Bulwark", min_days: 45, discord_role_id: null }],
    });
  });

  it("niets veranderd = lege lijst", () => {
    const v: Record<string, string> = { "dagen:Bulwark": "30", "rol:Owner": "<@&123456789012345678>" };
    expect(leesLadder(tiers, (k) => v[k] ?? null, parseDiscordId)).toEqual({ wijzigingen: [] });
  });

  it("koppelt een fout aan het juiste veld", () => {
    const v: Record<string, string> = { "dagen:Bulwark": "-3" };
    expect(leesLadder(tiers, (k) => v[k] ?? null, parseDiscordId)).toMatchObject({ fout: { veld: "dagen:Bulwark" } });
    const w: Record<string, string> = { "dagen:Bulwark": "30", "rol:Owner": "abc" };
    expect(leesLadder(tiers, (k) => w[k] ?? null, parseDiscordId)).toMatchObject({ fout: { veld: "rol:Owner" } });
  });

  it("weigert een hogere rank met minder dagen dan een lagere", () => {
    const ladder: RankTier[] = [
      tiers[0],
      { name: "Justiciar", sort_order: 30, min_days: 90, is_auto: true, is_endpoint: false, discord_role_id: null },
    ];
    const hoog: Record<string, string> = { "dagen:Bulwark": "30", "dagen:Justiciar": "10" };
    expect(leesLadder(ladder, (k) => hoog[k] ?? null, parseDiscordId)).toMatchObject({ fout: { veld: "dagen:Justiciar" } });
    const laag: Record<string, string> = { "dagen:Bulwark": "120", "dagen:Justiciar": "90" };
    expect(leesLadder(ladder, (k) => laag[k] ?? null, parseDiscordId)).toMatchObject({ fout: { veld: "dagen:Bulwark" } });
  });
});
