import { describe, expect, it } from "vitest";

import { leesSortering, sorteerOp, volgendeSortering } from "./sorteren";

describe("sorteren", () => {
  const standaard = { sleutel: "rsn", aflopend: false };

  it("leest de sortering uit de URL en valt terug op de standaard", () => {
    expect(leesSortering("-dagen", ["rsn", "dagen"], standaard)).toEqual({ sleutel: "dagen", aflopend: true });
    expect(leesSortering("hack", ["rsn"], standaard)).toEqual(standaard);
    expect(leesSortering(undefined, ["rsn"], standaard)).toEqual(standaard);
  });

  it("draait dezelfde kolom om en begint een nieuwe kolom vooraan", () => {
    expect(volgendeSortering(standaard, "rsn")).toBe("-rsn");
    expect(volgendeSortering(standaard, "dagen", true)).toBe("-dagen");
    expect(volgendeSortering({ sleutel: "dagen", aflopend: true }, "dagen")).toBe("dagen");
  });

  it("zet lege waarden altijd onderaan", () => {
    const rijen = [{ n: "a", d: 5 }, { n: "b", d: null }, { n: "c", d: 30 }];
    expect(sorteerOp(rijen, (r) => r.d, false).map((r) => r.n)).toEqual(["a", "c", "b"]);
    expect(sorteerOp(rijen, (r) => r.d, true).map((r) => r.n)).toEqual(["c", "a", "b"]);
  });

  it("sorteert tekst op zijn Nederlands", () => {
    expect(sorteerOp(["zeta", "Alfa", "bèta"], (r) => r, false)).toEqual(["Alfa", "bèta", "zeta"]);
  });
});
