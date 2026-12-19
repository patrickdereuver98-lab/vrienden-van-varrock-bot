import { describe, expect, it } from "vitest";

import {
  berekenScores, bossesOpKaart, combatLevel, geefNiveaus, kandidaten, leesNamenlijst, referentie, samenvatting, verdeel,
  zoekLeden, type Kandidaat, type LidStats,
} from "./teamindeling";

const niveauVan = (score: number) => (score >= 75 ? "endgame" : score >= 50 ? "midgame" : "beginner") as Kandidaat["niveau"];
const lid = (naam: string, score: number, discord = naam): Kandidaat => ({
  discord_id: discord, naam, discord_name: null, wom_player_id: null, combat: 100, totaal: 2000, ehb: 0, ehp: null, kc: {},
  score, niveau: niveauVan(score),
});
const ruw = (naam: string, o: Partial<Kandidaat> = {}) => ({
  discord_id: naam, naam, discord_name: null, wom_player_id: null, combat: 100, totaal: 2000, ehb: 100, ehp: null, kc: {}, ...o,
});

describe("speelsterkte", () => {
  it("rekent het combat level volgens de OSRS-formule", () => {
    expect(combatLevel({ attack: 99, strength: 99, defence: 99, hitpoints: 99, ranged: 99, magic: 99, prayer: 99 })).toBe(126);
    expect(combatLevel({})).toBe(3);
    expect(combatLevel({ attack: 60, strength: 70, defence: 60, hitpoints: 65, ranged: 70, magic: 70, prayer: 43 })).toBe(78);
  });
  it("geeft een maxed boss-speler 100 en een nieuw account 0", () => {
    const [max, nieuw] = berekenScores([
      ruw("Max", { combat: 126, totaal: 2277, ehb: 900, ehp: 2000, kc: { zulrah: 3000 } }),
      ruw("Nieuw", { combat: 3, totaal: 32, ehb: 0, ehp: 0, kc: {} }),
    ], ["zulrah"]);
    expect(max.score).toBe(100);
    expect(nieuw.score).toBe(0);
  });
  it("laat de KC op de kaart zwaar meetellen", () => {
    const [veel, weinig] = berekenScores([ruw("Veel", { ehp: 500, kc: { vorkath: 500 } }), ruw("Weinig", { ehp: 500, kc: { vorkath: 0 } })], ["vorkath"]);
    expect(veel.score - weinig.score).toBeCloseTo(30, 0);
    const zonderKaart = berekenScores([ruw("A")], [])[0].score;
    expect(zonderKaart).toBeGreaterThan(0);
  });
  it("neemt het 90e percentiel als referentie voor KC", () => {
    expect(referentie([0, 0, 0])).toBe(25);
    expect(referentie(Array.from({ length: 10 }, (_, i) => (i + 1) * 100))).toBe(1000);
  });
  it("verdeelt niveaus binnen de groep: 30% endgame, 30% beginner", () => {
    const n = geefNiveaus(Array.from({ length: 10 }, (_, i) => ({ discord_id: String(i), score: i * 10 })));
    expect(n.filter((k) => k.niveau === "endgame").map((k) => k.discord_id)).toEqual(["7", "8", "9"]);
    expect(n.filter((k) => k.niveau === "beginner").map((k) => k.discord_id)).toEqual(["0", "1", "2"]);
  });
  it("laat leden zonder Discord weg", () => {
    const rij = (discord_id: string | null): LidStats => ({
      member_id: "m", discord_id, naam: "Zezima", discord_name: null, ehb: 10, totaal: 1500,
      attack: 80, strength: 80, defence: 80, hitpoints: 80, ranged: 80, magic: 80, prayer: 70,
    });
    const k = kandidaten([rij("123"), rij(null)]);
    expect(k).toHaveLength(1);
    expect(k[0]).toMatchObject({ discord_id: "123", naam: "Zezima", ehb: 10, ehp: null });
  });
  it("gebruikt actuele WOM-waarden als die er zijn", () => {
    const rij: LidStats = {
      member_id: "m", discord_id: "1", naam: "Zezima", discord_name: null, ehb: 10, totaal: 1500, wom_player_id: 42,
      attack: 80, strength: 80, defence: 80, hitpoints: 80, ranged: 80, magic: 80, prayer: 70,
    };
    const [k] = kandidaten([rij], { ehb: { 42: 250.4 }, ehp: { 42: 800 }, zulrah: { 42: 1200 } }, ["zulrah", "vorkath"]);
    expect(k).toMatchObject({ ehb: 250, ehp: 800, kc: { zulrah: 1200, vorkath: 0 } });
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

describe("bossesOpKaart", () => {
  const bosses = [
    { sleutel: "zulrah", label: "Zulrah", pagina: "Zulrah" },
    { sleutel: "vorkath", label: "Vorkath", pagina: "Vorkath" },
    { sleutel: "kreearra", label: "Kree'arra", pagina: "Kree'arra" },
  ];
  it("herkent bosses aan drops en aan de naam op een tegel", () => {
    const drops = { Zulrah: ["Tanzanite fang", "Magic fang"], Vorkath: ["Draconic visage"] };
    expect(bossesOpKaart(["Tanzanite fang", "Zulrahs scales x", "Twisted bow"], drops, bosses)).toEqual(["zulrah"]);
    expect(bossesOpKaart(["Kree'arra", "Draconic visage"], drops, bosses)).toEqual(["vorkath", "kreearra"]);
  });
});
