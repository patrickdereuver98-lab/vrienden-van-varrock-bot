import { describe, expect, it } from "vitest";

import { datumTekst } from "./tijd";

describe("datumTekst", () => {
  it("schrijft de gekozen tijd uit met 24-uursklok", () => {
    const nu = new Date("2026-06-01T12:00:00Z");
    expect(datumTekst("2026-12-19T20:00", nu)).toBe("zaterdag 19 december om 20:00");
    expect(datumTekst("2027-01-02T20:00", nu)).toBe("zaterdag 2 januari 2027 om 20:00");
    expect(datumTekst("2026-01-05T08:05", nu)).toBe("maandag 5 januari om 08:05");
  });
  it("geeft null bij een lege of ongeldige waarde", () => {
    expect(datumTekst("")).toBeNull();
    expect(datumTekst("2026-02-31T10:00")).toBeNull();
  });
});
