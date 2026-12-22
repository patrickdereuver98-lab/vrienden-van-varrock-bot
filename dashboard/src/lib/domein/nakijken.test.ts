import { describe, expect, it } from "vitest";

import { kiesUitRij } from "./nakijken";

const rij = [
  { id: "b", created_at: "2026-12-22T09:00:00+00:00" },
  { id: "c", created_at: "2026-12-22T10:00:00+00:00" },
  { id: "a", created_at: "2026-12-22T08:00:00+00:00" },
];

describe("kiesUitRij", () => {
  it("opent de oudste en zet Later op de volgende", () => {
    const k = kiesUitRij(rij);
    expect([k.rij.map((r) => r.id), k.open?.id, k.later?.id]).toEqual([["a", "b", "c"], "a", "b"]);
  });

  it("gaat van de laatste weer naar de eerste", () => {
    expect(kiesUitRij(rij, "c").later?.id).toBe("a");
  });

  it("valt terug op de oudste als de keuze al beoordeeld is", () => {
    expect(kiesUitRij(rij, "weg").open?.id).toBe("a");
  });

  it("kent een lege rij en een rij van één", () => {
    expect(kiesUitRij([]).open).toBeNull();
    expect(kiesUitRij([rij[0]]).later).toBeNull();
  });
});
