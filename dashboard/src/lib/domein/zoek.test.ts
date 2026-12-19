import { describe, expect, it } from "vitest";

import { bevatAlles, eenVan, getalPast, jaNee, parseZoek, zoekUitParams } from "./zoek";

describe("zoeken met filters", () => {
  it("splitst tekst en bekende filters, onbekende sleutels blijven tekst", () => {
    expect(parseZoek('rank:Warden "Mr Harkie" discord:nee foo:bar', ["rank", "discord"])).toEqual({
      tekst: ["mr harkie", "foo:bar"], filters: { rank: ["warden"], discord: ["nee"] },
    });
  });

  it("ondersteunt een filter met aanhalingstekens en meerdere waarden", () => {
    expect(parseZoek('rank:"max rank" rank:owner', ["rank"]).filters.rank).toEqual(["max rank", "owner"]);
  });

  it("zoekt los van hoofdletters, spaties, streepjes en apostrofs", () => {
    expect(bevatAlles(["kree"], ["Kree'arra"])).toBe(true);
    expect(bevatAlles(["tztok jad"], ["TzTok-Jad"])).toBe(true);
    expect(bevatAlles(["mr", "hark"], ["Mr Harkie", null])).toBe(true);
    expect(bevatAlles(["zulrah"], ["Vorkath"])).toBe(false);
  });

  it("vergelijkt getallen", () => {
    expect(getalPast(">365", 400)).toBe(true);
    expect(getalPast("<=30", 31)).toBe(false);
    expect(getalPast("30-90", 60)).toBe(true);
    expect(getalPast("abc", 1)).toBe(false);
    expect(getalPast(">1", null)).toBe(false);
  });

  it("leest ja/nee en matcht op prefix of alias", () => {
    expect(jaNee("nee")).toBe(false);
    expect(jaNee("ja")).toBe(true);
    expect(jaNee("misschien")).toBeNull();
    expect(eenVan(["koppel"], "koppeling_nodig")).toBe(true);
    expect(eenVan(["weg"], "verlaten", { weg: "verlaten" })).toBe(true);
    expect(eenVan(undefined, "x")).toBe(true);
  });
});

describe("zoekUitParams", () => {
  it("voegt gekozen filters toe aan de zoektekst", () => {
    expect(zoekUitParams({ q: "zezima", status: "actief", rank: "" }, ["status", "rank"])).toBe("zezima status:actief");
    expect(zoekUitParams({}, ["status"])).toBe("");
  });
});

describe("zoekUitParams met spaties", () => {
  it("houdt een naam met spaties bij elkaar", () => {
    const q = zoekUitParams({ q: "sync", wie: "Jan de Vries" }, ["wie"]);
    expect(parseZoek(q, ["wie"])).toEqual({ tekst: ["sync"], filters: { wie: ["jan de vries"] } });
  });
});
