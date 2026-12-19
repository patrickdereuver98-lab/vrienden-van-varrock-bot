import { describe, expect, it } from "vitest";

import { foutRegel, isSysteemFout, wijzigingTekst, wijzigingen } from "./logboek";

describe("wijzigingen", () => {
  it("geeft alleen velden die echt veranderden", () => {
    const w = wijzigingen(
      { rank: "Protector", vast: false, datum: null, niveau: null },
      { rank: "Bronze", vast: false, datum: "", niveau: "endgame" },
    );
    expect(w).toEqual({ rank: { van: "Protector", naar: "Bronze" }, niveau: { van: null, naar: "endgame" } });
  });

  it("maakt er leesbare tekst van", () => {
    const w = wijzigingen({ rank: "Protector", vast: false, datum: "2024-01-01" }, { rank: "Bronze", vast: true, datum: null });
    expect(wijzigingTekst(w, { vast: "rank vast", datum: "join-datum" }))
      .toBe("rank: Protector → Bronze, rank vast: uit → aan, join-datum: 2024-01-01 → leeg");
  });
});

describe("isSysteemFout", () => {
  it("telt database- en programmeerfouten, geen invoerfouten", () => {
    expect(isSysteemFout(new Error("Opslaan mislukt: timeout"))).toBe(true);
    expect(isSysteemFout(new Error("Database: connection refused"))).toBe(true);
    expect(isSysteemFout(new TypeError("x is undefined"))).toBe(true);
    expect(isSysteemFout("kapot")).toBe(true);
    expect(isSysteemFout(new Error("Ongeldige tijd '25:00'."))).toBe(false);
  });
});

describe("foutRegel", () => {
  it("laat de querystring weg en kort af", () => {
    expect(foutRegel("/leden?q=geheim", new TypeError("x"))).toBe("Fout op /leden: TypeError: x");
    expect(foutRegel("/", new Error("a".repeat(500)))).toHaveLength(300);
  });
});
