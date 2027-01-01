import { describe, expect, it } from "vitest";

import {
  dropStandUit, gpTekst, itemsTekst, leesGp, parseItems, parseNakijkItems, regelsUit, valideerDropEvent,
} from "./drop";

describe("gp", () => {
  it("toont gp zoals de bot", () => {
    expect(gpTekst(20_000_000)).toBe("20m");
    expect(gpTekst(3_330_000)).toBe("3,33m");
    expect(gpTekst(450_000)).toBe("450k");
    expect(gpTekst(1_500)).toBe("1,5k");
    expect(gpTekst(800)).toBe("800 gp");
  });
  it("leest bedragen", () => {
    expect(leesGp("20m")).toBe(20_000_000);
    expect(leesGp("2,5M gp")).toBe(2_500_000);
    expect(leesGp("500k")).toBe(500_000);
    expect(leesGp("500.000")).toBe(500_000);
    expect(leesGp("1.500")).toBe(1_500);
    expect(leesGp("")).toBe(0);
    expect(leesGp("veel")).toBeNull();
  });
});

describe("items", () => {
  it("één per regel, zonder dubbele", () => {
    expect(parseItems("Dharok's helm\ndharok's helm, Ahrim's staff\n\n")).toEqual(["Dharok's helm", "Ahrim's staff"]);
  });
  it("nakijken: aantal en schrijfwijze", () => {
    const r = parseNakijkItems("2x dharoks helm\nAhrim's staff\nBolt rack", ["Dharok's helm", "Ahrim's staff"]);
    expect(r.items).toEqual([{ naam: "Dharok's helm", aantal: 2 }, { naam: "Ahrim's staff", aantal: 1 }]);
    expect(r.onbekend).toEqual(["Bolt rack"]);
    expect(itemsTekst(r.items)).toBe("2x Dharok's helm\nAhrim's staff");
  });
});

describe("regels en stand", () => {
  it("robuust inlezen", () => {
    expect(regelsUit(null).marge_minuten).toBe(15);
    expect(regelsUit({ items: ["A", 3], automatisch: false }).items).toEqual(["A"]);
    expect(regelsUit({ automatisch: false }).automatisch).toBe(false);
    expect([regelsUit(null).dink, regelsUit({ dink: true }).dink]).toEqual([false, true]);
  });
  it("live stand", () => {
    expect(dropStandUit({ regels: [{ positie: 1, rsn: "Henk", items: 2, waarde: 10 }, { rsn: 3 }] })).toEqual([
      { positie: 1, rsn: "Henk", items: 2, waarde: 10 }]);
    expect(dropStandUit(null)).toEqual([]);
  });
});

describe("valideerDropEvent", () => {
  const nu = new Date("2026-12-19T12:00:00Z");
  const basis = {
    titel: "Barrows", start: new Date("2026-12-20T19:30:00Z"), eind: new Date("2026-12-20T20:30:00Z"),
    items: ["A"], pot: 20_000_000, hoofdprijs: 5_000_000, wachtwoord: "Broederliefde", kanaal: "1583126568002265212", marge: 15,
  };
  it("goed", () => expect(valideerDropEvent(basis, nu)).toBeNull());
  it("fouten per veld", () => {
    expect(valideerDropEvent({ ...basis, items: [] }, nu)?.[0]).toBe("items");
    expect(valideerDropEvent({ ...basis, pot: null }, nu)?.[0]).toBe("pot");
    expect(valideerDropEvent({ ...basis, kanaal: "abc" }, nu)?.[0]).toBe("kanaal");
    expect(valideerDropEvent({ ...basis, wachtwoord: " " }, nu)?.[0]).toBe("wachtwoord");
    expect(valideerDropEvent({ ...basis, eind: basis.start }, nu)?.[0]).toBe("eind");
  });
});
