import { describe, expect, it } from "vitest";

import type { Winnaar } from "./leaderboard";
import { bouwOverzicht, voorLid, type LidRij } from "./leden-overzicht";
import type { RankTier } from "./ranks";

const tier = (name: string, sort_order: number, min_days: number | null): RankTier =>
  ({ name, sort_order, min_days, is_auto: min_days !== null, is_endpoint: min_days === null, discord_role_id: "99" });
const tiers = [tier("Protector", 10, 0), tier("Bulwark", 20, 30), tier("Berserker", 130, null)];
const lid = (deel: Partial<LidRij>): LidRij => ({
  id: "m1", discord_id: "123456789012345678", status: "actief", manual_override: false, current_rank: "Protector",
  joined_clan_at: "2026-12-01", source: "bot", member_accounts: [{ rsn: "Zezima", is_primary: true }], ...deel,
});
const winnaar = (deel: Partial<Winnaar>): Winnaar => ({
  event_type: "BOTW", event_titel: "Vorkath", metric: "vorkath", geeindigd_op: "2026-12-20T12:00:00Z",
  positie: 1, rsn: "Zezima", gained: 40, ...deel,
});
const bouw = (leden: LidRij[], winnaars: Winnaar[] = [], oudeNamen: { member_id: string; oude_rsn: string }[] = []) =>
  bouwOverzicht({ leden, tiers, winnaars, oudeNamen }, new Date("2026-12-28T12:00:00Z"), "2026-12-28");

describe("ledenoverzicht", () => {
  it("geeft rank, volgende rank-up en uitslagen, ook onder een oude naam", () => {
    const uit = bouw([lid({})], [
      winnaar({}), winnaar({ rsn: "Oudje", positie: 3, geeindigd_op: "2026-12-10T12:00:00Z" }),
      winnaar({ positie: 4 }), winnaar({ event_type: "BINGO" }),
    ], [{ member_id: "m1", oude_rsn: "Oudje" }]).leden[0].lid;
    expect(uit).toMatchObject({ naam: "Zezima", rank: "Protector", achievement_rank: null, gewonnen: 1, podiums: 2 });
    expect(uit.volgende_rankup).toEqual({ rank: "Bulwark", datum: "2026-12-31" });
  });

  it("geeft een achievement rank apart en zonder volgende rank-up", () => {
    expect(bouw([lid({ current_rank: "Berserker" })]).leden[0].lid)
      .toMatchObject({ achievement_rank: "Berserker", volgende_rankup: null });
  });

  it("geeft een oude naam niet aan twee leden", () => {
    const uit = bouw(
      [lid({}), lid({ id: "m2", discord_id: null, member_accounts: [{ rsn: "Anna", is_primary: true }] })],
      [winnaar({})], [{ member_id: "m2", oude_rsn: "Zezima" }]);
    expect(uit.leden.map((l) => [l.lid.naam, l.lid.podiums])).toEqual([["Anna", 0], ["Zezima", 1]]);
  });

  it("zegt wie de ingelogde is, zonder Discord-ID's mee te geven", () => {
    const overzicht = bouw([lid({})]);
    const uit = voorLid(overzicht, "123456789012345678");
    expect(uit.ik).toBe("Zezima");
    expect(JSON.stringify(uit)).not.toMatch(/123456789012345678|discord/i);
    expect(voorLid(overzicht, "999").ik).toBeNull();
  });
});
