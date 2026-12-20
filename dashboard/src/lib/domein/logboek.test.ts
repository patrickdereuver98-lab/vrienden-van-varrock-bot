import { describe, expect, it } from "vitest";

import { foutRegel, isSysteemFout, magLoggen, wijzigingTekst, wijzigingen } from "./logboek";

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
    expect(isSysteemFout(new Error('Opslaan mislukt: duplicate key value violates unique constraint "x"'))).toBe(false);
  });
});

describe("foutRegel", () => {
  it("laat de querystring weg en kort af", () => {
    expect(foutRegel("/leden?q=geheim", new TypeError("x"))).toBe("Fout op /leden: TypeError: x");
    expect(foutRegel("/", new Error("a".repeat(500)))).toHaveLength(300);
  });
});

describe("magLoggen", () => {
  it("laat dezelfde regel hooguit eens per minuut door en begrenst het totaal", () => {
    const staat = new Map<string, number>();
    expect(magLoggen(staat, "a", 0)).toBe(true);
    expect(magLoggen(staat, "a", 30_000)).toBe(false);
    expect(magLoggen(staat, "a", 61_000)).toBe(true);
    const vol = new Map<string, number>();
    for (let i = 0; i < 3; i++) expect(magLoggen(vol, `r${i}`, 0, 60_000, 3)).toBe(true);
    expect(magLoggen(vol, "r9", 1000, 60_000, 3)).toBe(false);
  });
});

describe("logboek: details en periode", () => {
  it("toont wijzigingen als oud → nieuw en andere waarden gewoon", async () => {
    const { detailRegels } = await import("./logboek");
    expect(detailRegels({ current_rank: { van: "Bronze", naar: "Iron" }, member_id: "abc", rol: { naar: null } },
      { current_rank: "rank" })).toEqual(["rank: Bronze → Iron", "member id: abc", "rol: leeg"]);
    expect(detailRegels(null)).toEqual([]);
  });

  it("rekent de periode terug vanaf nu", async () => {
    const { periodeSinds } = await import("./logboek");
    const nu = new Date("2026-12-20T12:00:00Z");
    expect(periodeSinds("week", nu)).toBe("2026-12-13T12:00:00.000Z");
    expect(periodeSinds("onzin", nu)).toBeNull();
    expect(periodeSinds("constructor", nu)).toBeNull();
  });
});
