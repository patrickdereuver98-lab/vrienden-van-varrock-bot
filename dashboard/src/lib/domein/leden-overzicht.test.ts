import { describe, expect, it } from "vitest";

import type { Winnaar } from "./leaderboard";
import type { OudeNaam } from "./deelname";
import { bouwOverzicht, voorLid, wasToenVan, type LidRij } from "./leden-overzicht";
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
const bouw = (leden: LidRij[], winnaars: Winnaar[] = [], oudeNamen: OudeNaam[] = []) =>
  bouwOverzicht({ leden, tiers, winnaars, oudeNamen }, new Date("2026-12-28T12:00:00Z"), "2026-12-28");

describe("ledenoverzicht", () => {
  it("geeft rank, volgende rank-up en uitslagen, ook onder een oude naam", () => {
    const uit = bouw([lid({})], [
      winnaar({}), winnaar({ rsn: "Oudje", positie: 3, geeindigd_op: "2026-12-10T12:00:00Z" }),
      winnaar({ positie: 4 }), winnaar({ event_type: "BINGO" }),
    ], [{ member_id: "m1", oude_rsn: "Oudje", gewijzigd_op: "2026-12-15T00:00:00Z" }]).leden[0].lid;
    expect(uit).toMatchObject({ naam: "Zezima", rank: "Protector", achievement_rank: null, gewonnen: 1, podiums: 2 });
    expect(uit.volgende_rankup).toEqual({ rank: "Bulwark", datum: "2026-12-31" });
  });

  it("geeft een achievement rank apart en zonder volgende rank-up", () => {
    expect(bouw([lid({ current_rank: "Berserker" })]).leden[0].lid)
      .toMatchObject({ achievement_rank: "Berserker", volgende_rankup: null });
  });

  const anna = (deel: Partial<LidRij> = {}) =>
    lid({ id: "m2", discord_id: null, member_accounts: [{ rsn: "Anna", is_primary: true }], ...deel });
  const wissel = (member_id: string, gewijzigd_op: string): OudeNaam => ({ member_id, oude_rsn: "Zezima", gewijzigd_op });
  const podiums = (uit: ReturnType<typeof bouw>) => uit.leden.map((l) => [l.lid.naam, l.lid.podiums]);

  it("geeft de winst aan wie de naam toen had, ook als een ander hem heeft overgenomen", () => {
    expect(podiums(bouw([lid({}), anna()], [winnaar({})], [wissel("m2", "2026-12-22T00:00:00Z")])))
      .toEqual([["Anna", 1], ["Zezima", 0]]);
  });

  it("geeft een gedeelde oude naam aan de eerste die hem na het event inruilde", () => {
    const uit = bouw(
      [lid({ member_accounts: [{ rsn: "Bob", is_primary: true }] }), anna()], [winnaar({})],
      [wissel("m1", "2026-12-25T00:00:00Z"), wissel("m2", "2026-12-22T00:00:00Z")]);
    expect(podiums(uit)).toEqual([["Anna", 1], ["Bob", 0]]);
  });

  it("schuift de winst van een vertrokken lid niet door", () => {
    const vertrokken = lid({ status: "verlaten" });
    expect(podiums(bouw([vertrokken, anna()], [winnaar({})], [wissel("m2", "2026-12-01T00:00:00Z")]))).toEqual([["Anna", 0]]);
  });

  it("zegt wie de ingelogde is, zonder Discord-ID's mee te geven", () => {
    const overzicht = bouw([lid({})]);
    const uit = voorLid(overzicht, "123456789012345678");
    expect(uit.ik).toBe("Zezima");
    expect(JSON.stringify(uit)).not.toMatch(/123456789012345678|discord/i);
    expect(voorLid(overzicht, "999")).toMatchObject({ ik: null, mijn: null });
  });

  it("geeft de voortgang en deelname alleen aan het lid zelf", () => {
    const mee = [{ soort: "LOS", titel: "Mass van Anna", datum: "2026-12-20T19:00:00Z" }];
    const overzicht = bouwOverzicht({
      leden: [lid({}), anna({ discord_id: "2" })], tiers, winnaars: [], oudeNamen: [], deelname: new Map([["m2", mee]]),
    }, new Date("2026-12-28T12:00:00Z"), "2026-12-28");
    expect(voorLid(overzicht, "2").mijn).toEqual({
      rank: "Protector", dagen: 27, volgende_rankup: { rank: "Bulwark", datum: "2026-12-31", dagen_te_gaan: 3 }, meegedaan: mee });
    expect(JSON.stringify(voorLid(overzicht, "123456789012345678"))).not.toContain("Mass van Anna");
  });
});

describe("wasToenVan", () => {
  const oud = [{ oude_rsn: "Oude Naam", gewijzigd_op: "2026-06-01T00:00:00Z" }];
  it("telt een oude naam alleen tot de wissel", () => {
    expect(wasToenVan("oude naam", "2026-05-01T00:00:00Z", ["nieuw"], oud)).toBe(true);
    expect(wasToenVan("oude naam", "2026-07-01T00:00:00Z", ["nieuw"], oud)).toBe(false);
    expect(wasToenVan("nieuw", "2026-07-01T00:00:00Z", ["nieuw"], oud)).toBe(true);
  });
});
