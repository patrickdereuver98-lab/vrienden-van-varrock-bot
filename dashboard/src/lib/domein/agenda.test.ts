import { describe, expect, it } from "vitest";

import { balken, maandagVan } from "./agenda";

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
