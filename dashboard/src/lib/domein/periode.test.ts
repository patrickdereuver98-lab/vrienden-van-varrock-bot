import { describe, expect, it } from "vitest";

import { minutenTussenVelden, veldPlusMinuten } from "./tijd";

describe("periode van een event", () => {
  it("telt op de wandklok, ook over een maandgrens", () => {
    expect(veldPlusMinuten("2026-12-19T20:00", 90)).toBe("2026-12-19T21:30");
    expect(veldPlusMinuten("2026-12-28T20:00", 7 * 1440)).toBe("2027-01-04T20:00");
  });

  it("weet hoe lang een periode duurt", () => {
    expect(minutenTussenVelden("2026-12-19T20:00", "2026-12-22T20:00")).toBe(3 * 1440);
    expect(minutenTussenVelden("2026-12-19T20:00", "")).toBeNull();
  });

  it("weigert ongeldige waarden", () => {
    expect(veldPlusMinuten("morgen", 60)).toBeNull();
  });
});
