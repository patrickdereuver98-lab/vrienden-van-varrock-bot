import { describe, expect, it } from "vitest";

import { gp, houders, leesBedrag, prijsBoekingen, standBericht, uitkeringBericht, zelfdeHouder } from "./clanpot";

describe("clanpot", () => {
  it("leest bedragen zoals de bot", () => {
    expect(["20M", "5,000K", "2.5m", "1.000.000 gp", "0", "veel", "1.00.0", "-5m"].map(leesBedrag))
      .toEqual([20e6, 5e6, 2.5e6, 1e6, 0, null, null, null]);
  });
  it("toont bedragen kort als dat precies kan", () => {
    expect(["0.125b", "0,500m"].map(leesBedrag)).toEqual([125e6, 5e5]);
    expect([125e6, 2.5e6, 750e3, 1234567, -20e6, 0].map(gp)).toEqual(["125M", "2,5M", "750K", "1.234.567 gp", "-20M", "0 gp"]);
  });
  it("herkent een bestaande houder", () => {
    const delen = [{ houder: "Jesse", bedrag: 323e6 }];
    expect([" jesse ", "Leon"].map((n) => zelfdeHouder(n, delen))).toEqual(["Jesse", "Leon"]);
  });
  it("zet elke beheerder erin, ook met een leeg deel", () => {
    const uit = houders([{ rsn: "NLD", discord: "NLD | Jesse" }, { rsn: "eieren", discord: "Eieren" }],
      [{ houder: "nld", bedrag: 323e6, uitgekeerd: 20e6 }, { houder: "Leon", bedrag: 50e6 }, { houder: null, bedrag: 5e6 }]);
    expect(uit.map((h) => [h.label, h.bedrag, h.uitgekeerd]))
      .toEqual([["NLD | Jesse", 323e6, 20e6], ["Leon", 50e6, 0], ["eieren", 0, 0]]);
  });
  it("schrijft de twee updates", () => {
    expect(standBericht(125e6)).toBe("💰 De waarde in de clanpot is **125M**. Iedereen bedankt voor het doneren!");
    expect(standBericht(125e6, [{ wie: "Jan", bedrag: 5e6 }, { wie: "eieren", bedrag: 25e6 }, { wie: "Eieren", bedrag: 50e6 }]))
      .toBe("💰 Door de recente donaties van:\neieren: 75M\nJan: 5M\nis de clanpot verhoogd naar **125M**.");
    const veel = standBericht(1e9, Array.from({ length: 200 }, (_, i) => ({ wie: `Speler nummer ${i}`, bedrag: 1e6 })));
    expect(veel).toContain("en 170 anderen: 170M");
    expect(veel.length).toBeLessThan(1800);
    expect(uitkeringBericht({ bedrag: -20e6, wie: "Zezima", reden: "de bingo" }, 105e6))
      .toBe("💸 Door de winst van Zezima van **20M** bij de bingo is de clanpot nu **105M**.");
  });
});

describe("prijsBoekingen", () => {
  it("boekt gp en houdt andere prijzen apart", () => {
    const p = (rsn: string, prijs: string | null) => ({ sleutel: `e|${rsn}`, rsn, prijs, event: "BOTW Zulrah" });
    const { boekingen, geenBedrag } = prijsBoekingen([p("Piet", "20M"), p("Jan", "bond"), p("Kees", null)]);
    expect(boekingen).toEqual([{ sleutel: "e|Piet", wie: "Piet", bedrag: 20_000_000, reden: "BOTW Zulrah" }]);
    expect(geenBedrag.map((x) => x.rsn)).toEqual(["Jan", "Kees"]);
  });
});
