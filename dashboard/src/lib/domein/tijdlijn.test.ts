import { describe, expect, it } from "vitest";

import { botStappen, eventMoment } from "./tijdlijn";

const basis = {
  status: "actief", start: "2026-12-20T19:00:00Z", eind: "2026-12-27T19:00:00Z", metric: "zulrah",
  aangekondigd: true, herinnering: 60, standInterval: 60,
};
const nu = new Date("2026-12-22T10:00:00Z");

describe("tijdlijn", () => {
  it("laat zien wat al geweest is bij een lopend event", () => {
    const stappen = botStappen(basis, nu);
    expect(stappen.map((s) => [s.titel, s.klaar])).toEqual([
      ["Aankondiging", true], ["Herinnering voor de start", false], ["Live stand", false], ["Laatste oproep", false], ["Uitslag", false],
    ]);
    expect(stappen[1].wanneer).toContain("voorbij");
    expect(stappen[2].bezig).toBe(true);
  });

  it("stopt na de startherinnering zonder boss of skill", () => {
    expect(botStappen({ ...basis, metric: "" }, nu)).toHaveLength(2);
  });

  it("zegt hoelang het nog duurt", () => {
    expect(eventMoment("actief", basis.start, basis.eind, "Loopt", nu)).toBe("nog 6 dagen");
    expect(eventMoment("afgelopen", basis.start, basis.eind, "Afgelopen", nu)).toBe("Afgelopen");
  });
});
