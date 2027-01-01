import { describe, expect, it } from "vitest";

import {
  berekenScores, bossesOpKaart, combatLevel, kandidaten, niveauVolgensRegels, leesNamenlijst, referentie, samenvatting, verdeel,
  STANDAARDTEAM, leesTeams, teamNamen, zetAantalTeams, zoekLeden,
  type Kandidaat, type LidStats, type TeamConcept,
} from "./teamindeling";

const niveauVan = (score: number) => (score >= 75 ? "endgame" : score >= 50 ? "midgame" : "beginner") as Kandidaat["niveau"];
const lid = (naam: string, score: number, discord = naam): Kandidaat => ({
  member_id: discord, discord_id: discord, naam, berekend: niveauVan(score), reden: "", eigen: null, raids: null, discord_name: null, wom_player_id: null, combat: 100, totaal: 2000, ehb: 0, ehp: null, kc: {},
  score, niveau: niveauVan(score),
});
const ruw = (naam: string, o: Partial<Kandidaat> = {}) => ({
  member_id: naam, discord_id: naam, eigen: null, raids: null, naam, discord_name: null, wom_player_id: null, combat: 100, totaal: 2000, ehb: 100, ehp: null,
  kc: {} as Record<string, number>, ...o,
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
  it("deelt in volgens vaste grenzen, los van de rest van de clan", () => {
    expect(niveauVolgensRegels({ combat: 126, ehb: 300, raids: 0 }).niveau).toBe("endgame");
    expect(niveauVolgensRegels({ combat: 122, ehb: 40, raids: 120 })).toEqual({ niveau: "endgame", reden: "combat 122 en 120 raids" });
    expect(niveauVolgensRegels({ combat: 110, ehb: 600, raids: null }).niveau).toBe("endgame");
    expect(niveauVolgensRegels({ combat: 124, ehb: 80, raids: 10 }).niveau).toBe("midgame");
    expect(niveauVolgensRegels({ combat: 105, ehb: 0, raids: null }).niveau).toBe("midgame");
    expect(niveauVolgensRegels({ combat: 93, ehb: 60, raids: null }).niveau).toBe("midgame");
    expect(niveauVolgensRegels({ combat: 93, ehb: 10, raids: null }).niveau).toBe("beginner");
    expect(niveauVolgensRegels({ combat: 70, ehb: 0, raids: null })).toEqual({ niveau: "beginner", reden: "combat 70" });
  });
  it("laat een eigen niveau van staff winnen en telt de raids op", () => {
    const rij: LidStats = {
      member_id: "m", discord_id: "1", naam: "Zezima", discord_name: null, ehb: 10, totaal: 2000, wom_player_id: 7,
      attack: 99, strength: 99, defence: 99, hitpoints: 99, ranged: 99, magic: 99, prayer: 99, niveau_override: null,
    };
    const [auto] = kandidaten([rij], { chambers_of_xeric: { 7: 40 }, theatre_of_blood: { 7: 20 } });
    expect(auto).toMatchObject({ raids: 60, berekend: "endgame", niveau: "endgame", eigen: null });
    const [eigen] = kandidaten([{ ...rij, niveau_override: "midgame" }], { chambers_of_xeric: { 7: 40 }, theatre_of_blood: { 7: 20 } });
    expect(eigen).toMatchObject({ berekend: "endgame", niveau: "midgame", eigen: "midgame" });
  });
  it("laat leden zonder Discord weg", () => {
    const rij = (discord_id: string | null): LidStats => ({
      member_id: "m", discord_id, naam: "Zezima", discord_name: null, ehb: 10, totaal: 1500,
      attack: 80, strength: 80, defence: 80, hitpoints: 80, ranged: 80, magic: 80, prayer: 70,
    });
    const k = kandidaten([rij("123"), rij(null)]);
    expect(kandidaten([rij("123"), rij(null)], {}, [], true)).toHaveLength(2);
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
  it("laat een cijfer aan het begin van een naam staan", () => {
    const met = [lid("Chris", 60), lid("1Chris", 70), lid("Cooking", 50), lid("99 Cooking", 90)];
    const { gevonden, onbekend } = leesNamenlijst(met, "1Chris\n99 Cooking\n2. Chris\n3 Cooking\n7even");
    expect(gevonden.map((k) => k.naam)).toEqual(["1Chris", "99 Cooking", "Chris", "Cooking"]);
    expect(onbekend).toEqual(["7even"]);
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

describe("teams samenstellen", () => {
  const t = (id: string, naam: string, vast = false): TeamConcept => ({ sleutel: id, id, naam, rol_id: null, vast });
  let nr = 0;
  const sleutel = () => `n${++nr}`;
  it("maakt teams met een naam en hergebruikt het standaardteam", () => {
    const uit = zetAantalTeams([t("a", STANDAARDTEAM)], 3, sleutel);
    expect(uit.map((x) => x.naam)).toEqual(["Saradomin", "Zamorak", "Guthix"]);
    expect(uit[0].id).toBe("a");
    expect(uit.slice(1).every((x) => x.id === null)).toBe(true);
  });
  it("houdt eigen namen en geeft geen dubbele", () => {
    expect(zetAantalTeams([t("a", "zamorak"), t("b", "De Hakkers")], 4, sleutel).map((x) => x.naam))
      .toEqual(["zamorak", "De Hakkers", "Saradomin", "Guthix"]);
  });
  it("haalt bij minder teams alleen weg wat weg kan", () => {
    expect(zetAantalTeams([t("a", "A"), t("b", "B", true), t("c", "C", true)], 2, sleutel).map((x) => x.id)).toEqual(["b", "c"]);
    expect(zetAantalTeams([t("a", "A", true), t("b", "B", true), t("c", "C", true)], 2, sleutel)).toHaveLength(3);
  });
  it("heeft genoeg namen, ook als er veel bezet zijn", () => {
    const namen = teamNamen(10, ["Saradomin", "Team 1"]);
    expect(new Set(namen).size).toBe(10);
    expect(namen).not.toContain("Team 1");
  });
});

describe("leesTeams", () => {
  const lid = "123456789012345678";
  const rij = (extra = {}) => ({ id: null, naam: "Rood", rol_id: null, leden: [lid], ...extra });
  const lees = (...rijen: unknown[]) => leesTeams(JSON.stringify(rijen), ["a", "b"]);
  it("leest geldige teams", () => {
    expect(lees(rij({ id: "a", naam: " Rood " }), rij({ naam: "Blauw", leden: [] })))
      .toEqual({ teams: [{ id: "a", naam: "Rood", rol_id: null, leden: [lid] }, { id: null, naam: "Blauw", rol_id: null, leden: [] }] });
  });
  it("weigert wat niet klopt", () => {
    expect(leesTeams("kapot", [])).toHaveProperty("fout");
    expect(lees()).toHaveProperty("fout");
    expect(lees(rij({ naam: " " }))).toHaveProperty("fout");
    expect(lees(rij(), rij({ naam: "rood", leden: [] }))).toEqual({ fout: "Er zijn twee teams met de naam rood." });
    expect(lees(rij(), rij({ naam: "Blauw" }))).toEqual({ fout: "Iemand staat in twee teams." });
    expect(lees(rij({ id: "weg" }))).toHaveProperty("fout");
    expect(lees(rij({ rol_id: "abc" }))).toHaveProperty("fout");
    expect(lees(rij({ rol_id: lid }), rij({ naam: "Blauw", leden: [], rol_id: lid }))).toHaveProperty("fout");
  });
});
