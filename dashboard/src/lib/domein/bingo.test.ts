import { describe, expect, it } from "vitest";

import {
  eisOmschrijving, bingoWinnaars, gewijzigdeTegels, leesPlanning, lijnen, opzetStappen, parseTegel, parseVakjes, ranglijst, startProblemen, tegelAlsTekst, tegelStand, tegelStanden,
  vakjesAlsTekst, volgendeStap, voortgang, voortgangTekst, winnaarTekst,
  type BingoTeam, type BingoVakje, type Inzending,
} from "./bingo";

describe("parseVakjes", () => {
  it("leest drops met aliassen en slaat lege regels over", () => {
    const { vakjes, fout } = parseVakjes("Twisted bow | tbow\n\nElder maul\nDWH|dragon warhammer | \nZenyte shard", 2);
    expect(fout).toBeUndefined();
    expect(vakjes[0].naam).toBe("Twisted bow");
    expect(vakjes[0].eis).toEqual({ aantal: 1, sets: [[[{ naam: "Twisted bow", aliassen: ["tbow"] }]]] });
    expect(vakjes[2].aliassen).toEqual(["DWH", "dragon warhammer"]);
  });
  it("meldt een verkeerd aantal of een regel zonder naam", () => {
    expect(parseVakjes("a\nb", 2).fout).toMatch(/4 tegels nodig; je hebt er 2/);
    expect(parseVakjes(" | alias\nb\nc\nd", 2).fout).toMatch(/Regel 1/);
    expect(parseVakjes("1. a\nb\n3. c\n4. d", 2).fout).toMatch(/alle tegels een nummer/);
    expect(parseVakjes("1. a\n1. b\n3. c\n4. d", 2).fout).toMatch(/Tegel 1 staat er twee keer/);
    expect(parseVakjes("1. a\n2. ?  # niet gelezen\n3. c\n4. d", 2).fout).toMatch(/Tegel 2: geen item/);
  });
  it("leest aantallen, of, plus en sets met genummerde tegels in willekeurige volgorde", () => {
    const tekst = [
      "4. Any set: Ahrim's hood + Ahrim's robetop ; Dharok's helm + Dharok's platebody",
      "1. 3x Black mask",
      "# commentaar telt niet",
      "2. Dragon axe / Dragon dagger  # nog checken",
      "3. Berserker ring + Archers ring",
    ].join("\n");
    const { vakjes, fout } = parseVakjes(tekst, 2);
    expect(fout).toBeUndefined();
    expect(vakjes.map((v) => v.naam)).toEqual(["3x Black mask", "Dragon axe / Dragon dagger", "Berserker ring + Archers ring", "Any set"]);
    expect(vakjes[0].eis.aantal).toBe(3);
    expect(vakjes[3].eis.sets).toHaveLength(2);
    expect(parseTegel("Ancient shard 9x").tegel?.eis.aantal).toBe(9);
    expect(parseTegel("Ancient shard x9").tegel?.eis.aantal).toBe(9);
    expect(parseTegel("Item 3").tegel?.naam).toBe("Item 3");
  });
  it("tekst en terug", () => {
    const tekst = vakjesAlsTekst([
      { positie: 1, naam: "B", aliassen: [], eis: null },
      { positie: 0, naam: "A", aliassen: ["x"], eis: null },
    ]);
    expect(tekst).toBe("1. A | x\n2. B");
    const regel = "5. Mix set: Helm A / Helm B + Body | b";
    const { tegel } = parseTegel(regel);
    expect(tegelAlsTekst({ positie: 4, ...tegel! })).toBe(regel);
    expect(tegelAlsTekst({ positie: 0, ...parseTegel("3x Black mask").tegel! })).toBe("1. 3x Black mask");
  });
});

describe("tegelStand", () => {
  const tegel = (regel: string) => parseTegel(regel).tegel!;
  const b = (item: string | null, aantal = 1, naam = "") => ({ item, aantal, naam });
  it("telt aantallen, of, plus en sets", () => {
    expect(tegelStand(tegel("3x Black mask"), [b("black mask", 2)])).toMatchObject({ gehaald: 2, nodig: 3, af: false });
    expect(tegelStand(tegel("Dragon axe / Dragon dagger"), [b("Dragon dagger")]).af).toBe(true);
    expect(tegelStand(tegel("A ring + B ring"), [b("A ring"), b("A ring")])).toMatchObject({ gehaald: 1, nodig: 2 });
    const sets = tegel("Any: A + B ; C + D + E");
    expect(tegelStand(sets, [])).toMatchObject({ gehaald: 0, nodig: 2 });
    expect(tegelStand(sets, [b("C"), b("D")])).toMatchObject({ gehaald: 2, nodig: 3 });
    expect(tegelStand(sets, [b(null, 1, "staff")])).toMatchObject({ af: true, door: ["staff"] });
  });
  it("eisOmschrijving alleen bij meer dan één item", () => {
    expect(eisOmschrijving(tegel("Dragon warhammer"))).toBeNull();
    expect(eisOmschrijving(tegel("Any: A / B"))).toBe("A / B");
  });
});

describe("voortgang", () => {
  it("telt rijen, kolommen en diagonalen", () => {
    expect(lijnen(5)).toHaveLength(12);
    const v = voortgang(3, new Set([0, 1, 2, 4, 8]));
    expect(v).toEqual({ vakjes: 5, totaal: 9, lijnen: 2, vol: false });
    expect(voortgangTekst(voortgang(3, new Set([0, 1, 2])))).toBe("3/9 vakjes · 1 lijn");
    expect(voortgang(3, new Set([0, 1, 2, 3, 4, 5, 6, 7, 8])).vol).toBe(true);
  });
});

const vakje = (id: string, positie: number): BingoVakje => ({ id, bingo_id: "b", positie, naam: id, aliassen: [], eis: null });
const team = (id: string, naam: string): BingoTeam => ({ id, bingo_id: "b", naam, rol_id: null, leden: [], kanalen: {} });
const inz = (team_id: string, vakje_id: string, status: Inzending["status"], created_at: string, naam = "x"): Inzending => ({
  id: `${team_id}${vakje_id}${created_at}`, bingo_id: "b", team_id, vakje_id, status, bron: "discord", naam,
  bestand: null, channel_id: null, message_id: null, ai: null, reden: null, beoordeeld_door: null, item: null, aantal: 1,
  created_at,
});

describe("standen en ranglijst", () => {
  const inzendingen = [
    inz("t1", "a", "goedgekeurd", "2", "Piet"), inz("t1", "a", "goedgekeurd", "1", "Jan"),
    inz("t1", "b", "twijfel", "3"), inz("t2", "a", "goedgekeurd", "4"), inz("t2", "b", "goedgekeurd", "5"),
  ];
  it("goedgekeurde inzendingen maken een tegel af", () => {
    const standen = tegelStanden([vakje("a", 0), vakje("b", 1)], inzendingen, "t1");
    expect(standen.get("a")).toMatchObject({ af: true, door: ["Jan", "Piet"] });
    expect(standen.get("b")?.af).toBe(false);
  });
  it("sorteert op lijnen en vakjes", () => {
    const stand = ranglijst(2, [team("t1", "Rood"), team("t2", "Blauw")], [vakje("a", 0), vakje("b", 1)], inzendingen);
    expect(stand.map((s) => s.team.naam)).toEqual(["Blauw", "Rood"]);
    expect(stand[0].voortgang.lijnen).toBe(1);
  });
  it("startProblemen", () => {
    const t = (naam: string, leden: string[] = []) => ({ naam, leden, rol_id: null });
    expect(startProblemen({ grootte: 2, aankondiging: "We beginnen!" }, [1, 2, 3, 4], [t("Clan")])).toEqual([]);
    expect(startProblemen({ grootte: 2, aankondiging: "We beginnen!" }, [1], [])).toHaveLength(2);
    expect(startProblemen({ grootte: 2, aankondiging: "We beginnen!" }, [1, 2, 3, 4], [t("Rood", ["1"]), t("Blauw")])).toEqual(["Blauw heeft nog geen leden."]);
    expect(startProblemen({ grootte: 2, aankondiging: "We beginnen!", eind_op: "2026-01-01T00:00:00Z" }, [1, 2, 3, 4], [t("Clan")])).toEqual(["De einddatum is al voorbij."]);
    expect(startProblemen({ grootte: 2 }, [1, 2, 3, 4], [t("Clan")])).toEqual(["Er is nog geen startbericht."]);
  });
});

describe("winnaarTekst", () => {
  const rij = (plek: number, team: string, vakjes: number, lijnen: number) =>
    ({ plek, team, vakjes, totaal: 25, lijnen, vol: false, drops: vakjes, topper: null });
  it("noemt de winnaar, ook bij een gedeelde eerste plek", () => {
    expect(winnaarTekst([rij(1, "Rood", 12, 2), rij(2, "Blauw", 9, 1)])).toBe("Rood (12/25 vakjes · 2 lijnen)");
    expect(winnaarTekst([rij(1, "Rood", 5, 1), rij(1, "Blauw", 5, 1)])).toBe("Rood en Blauw (5/25 vakjes · 1 lijn)");
  });
  it("zonder uitslag of zonder vakjes", () => {
    expect(winnaarTekst(null)).toBe("nog geen uitslag");
    expect(winnaarTekst([rij(1, "Rood", 0, 0)])).toBe("geen winnaar");
  });
});

describe("opzetten in stappen", () => {
  const b = { grootte: 3, status: "concept" as const, team_kanalen: true };
  const clan = team("t1", "Clan");
  const met = (id: string, leden: string[], kanalen = {}): BingoTeam => ({ ...team(id, id), leden, kanalen });
  const negen = Array(9).fill(0);
  it("staat in de volgorde kaart, items, teams, kanalen, starten", () => {
    expect(opzetStappen(b, [], [clan]).map((s) => s.sleutel)).toEqual(["kaart", "items", "teams", "kanalen", "starten"]);
  });
  it("gaat verder bij de eerste stap die nog niet klaar is", () => {
    expect(volgendeStap(opzetStappen(b, [], [clan]))).toBe("items");
    expect(volgendeStap(opzetStappen(b, negen, [met("a", ["1"]), met("b", [])]))).toBe("teams");
    expect(volgendeStap(opzetStappen(b, negen, [met("a", ["1"]), met("b", ["2"])]))).toBe("starten");
  });
  it("vertelt hoe het met de kanalen staat", () => {
    const uitleg = (bingo: Parameters<typeof opzetStappen>[0], teams: BingoTeam[]) => opzetStappen(bingo, negen, teams)[3].uitleg;
    const twee = [met("a", ["1"]), met("b", ["2"])];
    expect(uitleg(b, [clan])).toBe("Niet nodig");
    expect(uitleg(b, twee)).toBe("Komen bij de start");
    expect(uitleg({ ...b, status: "actief" }, twee)).toBe("Nog niet gemaakt");
    expect(uitleg({ ...b, team_kanalen: false }, twee)).toBe("Uit");
    expect(uitleg(b, twee.map((t) => ({ ...t, kanalen: { info: "1", inleveren: "2", chat: "3", spraak: "4" } })))).toBe("Staan klaar");
    expect(uitleg(b, twee.map((t) => ({ ...t, kanalen: { info: "1" } })))).toBe("Komen bij de start");
  });
});

describe("planning, prijzen en gewijzigde tegels", () => {
  const nu = new Date("2026-12-22T12:00:00Z");
  it("leest optionele start en einde in Nederlandse tijd", () => {
    expect(leesPlanning("", "", { moetToekomst: true }, nu)).toEqual({ planning: { start_op: null, eind_op: null } });
    expect(leesPlanning("2026-12-24T20:00", "2026-12-31T20:00", { moetToekomst: true }, nu))
      .toEqual({ planning: { start_op: "2026-12-24T19:00:00.000Z", eind_op: "2026-12-31T19:00:00.000Z" } });
    expect(leesPlanning("2026-12-31T20:00", "2026-12-24T20:00", { moetToekomst: true }, nu)).toMatchObject({ veld: "eind_op" });
    expect(leesPlanning("", "2026-12-01T20:00", { moetToekomst: true }, nu)).toMatchObject({ veld: "eind_op" });
  });
  it("geeft per plek een prijsregel aan teams die iets haalden", () => {
    const rij = (plek: number, team: string, vakjes: number) =>
      ({ plek, team, vakjes, totaal: 9, lijnen: 0, vol: false, drops: vakjes, topper: null });
    const uit = bingoWinnaars({ id: "b", titel: "Winter", created_at: "x", geeindigd_op: "y", prijzen: ["10M"],
      prijzen_uitgekeerd: ["team rood"], uitslag: [rij(1, "Team Rood", 5), rij(2, "Blauw", 3), rij(3, "Groen", 0)] });
    expect(uit.map((w) => [w.rsn, w.prijs, w.prijs_uitgekeerd])).toEqual([["Team Rood", "10M", true], ["Blauw", null, false]]);
  });
  it("ziet alleen andere items als wijziging", () => {
    const oud = parseVakjes("Dragon warhammer\nTwisted bow\nA + B\nElder maul", 2).vakjes
      .map((v, positie) => ({ ...v, positie }));
    const nieuw = parseVakjes("Hamer: dragon warhammer\nTanzanite fang\nB + A\n3x Elder maul", 2).vakjes;
    expect(gewijzigdeTegels(oud, nieuw)).toEqual([1]);
  });
});
