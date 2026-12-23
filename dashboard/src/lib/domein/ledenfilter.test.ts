import { describe, expect, it } from "vitest";

import { filterLeden, filterUitParams, type LidRij } from "./ledenfilter";

const lid = (over: Partial<LidRij>): LidRij => ({
  id: "1", rsn: "Eieren", oudeNamen: [], discord: null, gekoppeld: false, status: "actief", rank: "Sapphire", rankVolgorde: 0, vast: false,
  teHoog: false, niveau: null, niveauEigen: false, niveauVolgorde: null, join: "2026-01-01", dagen: 300, volgendeRank: null, volgendeDatum: null, xp30: null, ...over,
});
const namen = (r: LidRij[], p: Record<string, string>) => filterLeden(r, filterUitParams(p), "2026-12-22").map((x) => x.rsn);

describe("ledenfilter", () => {
  const rijen = [
    lid({}),
    lid({ rsn: "Jad", oudeNamen: ["Eierdop"], gekoppeld: true, volgendeDatum: "2027-01-04" }),
    lid({ rsn: "Weg", status: "verlaten" }),
  ];
  it("zoekt op een deel van de naam of een oude naam en laat vertrokken leden weg", () => {
    expect(namen(rijen, { q: "ei" })).toEqual(["Eieren", "Jad"]);
    expect(namen(rijen, {})).toEqual(["Eieren", "Jad"]);
  });
  it("filtert op Discord, status en aandacht, ook via oude links", () => {
    expect(namen(rijen, { status: "koppeling_nodig" })).toEqual(["Eieren"]);
    expect(namen(rijen, { status: "verlaten" })).toEqual(["Weg"]);
    expect(namen(rijen, { aandacht: "binnenkort" })).toEqual(["Jad"]);
  });
});

describe("zoekvelden per kolom", () => {
  const rijen = [
    lid({ rsn: "Zezima", discord: "zez", dagen: 400, niveau: "endgame", volgendeRank: "Sentry", volgendeDatum: "2026-12-01" }),
    lid({ rsn: "Woox", discord: "wx", dagen: 20, niveau: "midgame", volgendeRank: "Guardian", volgendeDatum: "2027-05-01" }),
  ];
  it("combineert naam, discord, niveau en volgende rank", () => {
    expect(namen(rijen, { naam: "zez" })).toEqual(["Zezima"]);
    expect(namen(rijen, { dnaam: "wx", niveau: "midgame" })).toEqual(["Woox"]);
    expect(namen(rijen, { volgende: "nu" })).toEqual(["Zezima"]);
    expect(namen(rijen, { volgende: "Guardian" })).toEqual(["Woox"]);
  });
  it("zoekt op het begin van wat je typt", () => {
    expect(namen(rijen, { niveau: "mid" })).toEqual(["Woox"]);
    expect(namen(rijen, { volgende: "guar" })).toEqual(["Woox"]);
    expect(namen(rijen, { volgende: "Nu" })).toEqual(["Zezima"]);
  });
  it("leest dagen als minimum of maximum en negeert halve invoer", () => {
    expect(namen(rijen, { dagen: "100" })).toEqual(["Zezima"]);
    expect(namen(rijen, { dagen: "<30" })).toEqual(["Woox"]);
    expect(namen(rijen, { dagen: ">400" })).toEqual([]);
    expect(namen(rijen, { dagen: "400" })).toEqual(["Zezima"]);
    expect(namen(rijen, { dagen: ">" })).toEqual(["Zezima", "Woox"]);
  });
});
