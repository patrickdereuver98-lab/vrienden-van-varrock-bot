import { describe, expect, it } from "vitest";

import {
  combatLevel, kandidaten, leesNamenlijst, niveauVan, samenvatting, speelsterkte, verdeel, zoekLeden,
  type Kandidaat, type LidStats,
} from "./teamindeling";

const lid = (naam: string, score: number, discord = naam): Kandidaat => ({
  discord_id: discord, naam, discord_name: null, combat: 100, totaal: 2000, ehb: 0, score, niveau: niveauVan(score),
});

describe("speelsterkte", () => {
  it("rekent het combat level volgens de OSRS-formule", () => {
    expect(combatLevel({ attack: 99, strength: 99, defence: 99, hitpoints: 99, ranged: 99, magic: 99, prayer: 99 })).toBe(126);
    expect(combatLevel({})).toBe(3);
    expect(combatLevel({ attack: 60, strength: 70, defence: 60, hitpoints: 65, ranged: 70, magic: 70, prayer: 43 })).toBe(78);
  });
  it("geeft een maxed boss-speler 100 en een nieuw account bijna 0", () => {
    expect(speelsterkte(126, 2277, 900)).toBe(100);
    expect(speelsterkte(3, 32, 0)).toBe(0);
  });
  it("deelt in op niveau", () => {
    expect(niveauVan(speelsterkte(123, 2166, 281))).toBe("endgame");
    expect(niveauVan(speelsterkte(110, 2035, 92))).toBe("midgame");
    expect(niveauVan(speelsterkte(70, 1100, 0))).toBe("beginner");
  });
  it("laat leden zonder Discord weg", () => {
    const rij = (discord_id: string | null): LidStats => ({
      member_id: "m", discord_id, naam: "Zezima", discord_name: null, ehb: 10, totaal: 1500,
      attack: 80, strength: 80, defence: 80, hitpoints: 80, ranged: 80, magic: 80, prayer: 70,
    });
    const k = kandidaten([rij("123"), rij(null)]);
    expect(k).toHaveLength(1);
    expect(k[0]).toMatchObject({ discord_id: "123", naam: "Zezima", ehb: 10 });
  });
});

describe("zoeken en lijsten", () => {
  const alle = [lid("Iron Mike", 60), lid("Lynx Titan", 99), { ...lid("Zezima", 80), discord_name: "zez_discord" }];
  it("vindt leden op RSN en Discord-naam", () => {
    expect(zoekLeden(alle, "titan").map((k) => k.naam)).toEqual(["Lynx Titan"]);
    expect(zoekLeden(alle, "zez discord").map((k) => k.naam)).toEqual(["Zezima"]);
    expect(zoekLeden(alle, "  ")).toEqual([]);
  });
  it("leest een geplakte inschrijflijst", () => {
    const { gevonden, onbekend } = leesNamenlijst(alle, "1. iron_mike\n@Lynx-Titan, Onbekende Speler\n- zezima\nzezima");
    expect(gevonden.map((k) => k.naam)).toEqual(["Iron Mike", "Lynx Titan", "Zezima"]);
    expect(onbekend).toEqual(["Onbekende Speler"]);
  });
});

describe("verdeel", () => {
  it("geeft elk team evenveel per niveau en ongeveer dezelfde sterkte", () => {
    const deelnemers = [95, 90, 85, 80, 70, 65, 60, 55, 40, 30, 20, 10].map((s, i) => lid(`Lid ${i}`, s));
    const teams = verdeel(deelnemers, 3);
    const s = teams.map(samenvatting);
    expect(s.map((x) => x.aantal)).toEqual([4, 4, 4]);
    for (const x of s) {
      expect(x.per.endgame).toBeGreaterThanOrEqual(1);
      expect(x.per.beginner).toBeGreaterThanOrEqual(1);
    }
    const gem = s.map((x) => x.gemiddeld);
    expect(Math.max(...gem) - Math.min(...gem)).toBeLessThanOrEqual(10);
  });
  it("houdt de teamgroottes gelijk (±1) bij een oneven aantal", () => {
    const teams = verdeel([90, 80, 76, 60, 55, 52, 51].map((s, i) => lid(`L${i}`, s)), 2);
    expect(teams.map((t) => t.length).sort()).toEqual([3, 4]);
  });
  it("werkt met nul deelnemers", () => {
    expect(verdeel([], 2)).toEqual([[], []]);
  });
});
