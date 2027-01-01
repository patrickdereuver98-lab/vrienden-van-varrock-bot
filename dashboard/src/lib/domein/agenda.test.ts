import { describe, expect, it } from "vitest";

import { balken, legeDagen, maandagVan } from "./agenda";

describe("agenda", () => {
  it("vindt de maandag, ook vanaf zondag", () => {
    expect(maandagVan("2026-12-22")).toBe("2026-12-21");
    expect(maandagVan("2026-12-27")).toBe("2026-12-21");
    expect(maandagVan("2026-12-21")).toBe("2026-12-21");
  });

  it("knipt af op de randen en laat weg wat erbuiten valt", () => {
    const uit = balken([
      { id: "voor", van: "2026-12-01", tot: "2026-12-10" },
      { id: "over", van: "2026-12-10", tot: "2026-12-22" },
      { id: "na", van: "2027-02-01", tot: "2027-02-02" },
    ], "2026-12-21", 7);
    expect(uit.map((b) => [b.id, b.begin, b.lengte])).toEqual([["over", 0, 2]]);
  });

  it("zet overlappende items onder elkaar en hergebruikt vrije regels", () => {
    const uit = balken([
      { id: "a", van: "2026-12-21", tot: "2026-12-23" },
      { id: "b", van: "2026-12-22", tot: "2026-12-22" },
      { id: "c", van: "2026-12-24", tot: "2026-12-25" },
    ], "2026-12-21", 7);
    expect(uit.map((b) => [b.id, b.regel])).toEqual([["a", 0], ["b", 1], ["c", 0]]);
  });
});

describe("legeDagen", () => {
  const item = (soort: string, van: string, tot: string) => ({ soort, van, tot });
  it("biedt alleen vrije dagen vanaf nu aan", () => {
    const uit = legeDagen([item("BOTW", "2026-12-30", "2026-12-31"), item("STEM", "2026-12-28", "2027-01-03")],
      "2026-12-28", "2026-12-29T12:00", 7);
    expect(uit).toEqual([null, "2026-12-29T20:00", null, null, "2027-01-01T20:00", "2027-01-02T20:00", "2027-01-03T20:00"]);
  });
  it("slaat vandaag over als het al avond is", () => {
    expect(legeDagen([], "2026-12-28", "2026-12-28T21:00", 2)).toEqual([null, "2026-12-29T20:00"]);
  });
});
