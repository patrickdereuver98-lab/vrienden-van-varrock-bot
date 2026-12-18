import { describe, expect, it } from "vitest";

import {
  afgevinkt, lijnen, parseVakjes, ranglijst, startProblemen, vakjesAlsTekst, voortgang, voortgangTekst,
  type BingoTeam, type BingoVakje, type Inzending,
} from "./bingo";

describe("parseVakjes", () => {
  it("leest drops met aliassen en slaat lege regels over", () => {
    const { vakjes, fout } = parseVakjes("Twisted bow | tbow\n\nElder maul\nDWH|dragon warhammer | \nZenyte shard", 2);
    expect(fout).toBeUndefined();
    expect(vakjes[0]).toEqual({ naam: "Twisted bow", aliassen: ["tbow"] });
    expect(vakjes[2]).toEqual({ naam: "DWH", aliassen: ["dragon warhammer"] });
  });
  it("meldt een verkeerd aantal of een regel zonder naam", () => {
    expect(parseVakjes("a\nb", 2).fout).toMatch(/4 drops nodig; je hebt er 2/);
    expect(parseVakjes(" | alias\nb\nc\nd", 2).fout).toMatch(/Regel 1/);
  });
  it("tekst en terug", () => {
    const tekst = vakjesAlsTekst([{ positie: 1, naam: "B", aliassen: [] }, { positie: 0, naam: "A", aliassen: ["x"] }]);
    expect(tekst).toBe("A | x\nB");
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

const vakje = (id: string, positie: number): BingoVakje => ({ id, bingo_id: "b", positie, naam: id, aliassen: [] });
const team = (id: string, naam: string): BingoTeam => ({ id, bingo_id: "b", naam, rol_id: null, leden: [] });
const inz = (team_id: string, vakje_id: string, status: Inzending["status"], created_at: string, naam = "x"): Inzending => ({
  id: `${team_id}${vakje_id}${created_at}`, bingo_id: "b", team_id, vakje_id, status, bron: "discord", naam,
  bestand: null, channel_id: null, message_id: null, ai: null, reden: null, beoordeeld_door: null, created_at,
});

describe("afgevinkt en ranglijst", () => {
  const inzendingen = [
    inz("t1", "a", "goedgekeurd", "2", "Piet"), inz("t1", "a", "goedgekeurd", "1", "Jan"),
    inz("t1", "b", "twijfel", "3"), inz("t2", "a", "goedgekeurd", "4"), inz("t2", "b", "goedgekeurd", "5"),
  ];
  it("eerste goedgekeurde telt", () => {
    const af = afgevinkt(inzendingen, "t1");
    expect([...af.keys()]).toEqual(["a"]);
    expect(af.get("a")?.naam).toBe("Jan");
  });
  it("sorteert op lijnen en vakjes", () => {
    const stand = ranglijst(2, [team("t1", "Rood"), team("t2", "Blauw")], [vakje("a", 0), vakje("b", 1)], inzendingen);
    expect(stand.map((s) => s.team.naam)).toEqual(["Blauw", "Rood"]);
    expect(stand[0].voortgang.lijnen).toBe(1);
  });
  it("startProblemen", () => {
    expect(startProblemen({ grootte: 2 }, [1, 2, 3, 4], [1])).toEqual([]);
    expect(startProblemen({ grootte: 2 }, [1], [])).toHaveLength(2);
  });
});
