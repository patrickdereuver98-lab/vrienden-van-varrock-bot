import { describe, expect, it } from "vitest";

import { aiRestTekst, aiStand } from "./ai-gebruik";

describe("aiStand", () => {
  // 29 december 07:30 in Nederland is nog 28 december in Californië.
  const nu = new Date("2026-12-29T06:30:00Z");

  it("telt per Amerikaanse dag, zoals Google", () => {
    expect(aiStand({ dag: "2026-12-28", aantal: 11 }, 18, nu)).toEqual({ gebruikt: 11, max: 18, rest: 7 });
    expect(aiStand({ dag: "2026-12-27", aantal: 18 }, 18, nu)).toEqual({ gebruikt: 0, max: 18, rest: 18 });
  });

  it("geeft niets zonder grens, en rekent zonder teller met de standaard", () => {
    expect(aiStand({ dag: "2026-12-28", aantal: 3 }, 0, nu)).toBeNull();
    expect(aiStand(undefined, undefined, nu)?.rest).toBe(18);
  });

  it("volgt een nieuwe grens meteen", () => {
    expect(aiStand({ dag: "2026-12-28", aantal: 18, max: 18 }, "100", nu)?.rest).toBe(82);
  });

  it("zegt wat er gebeurt als het op is", () => {
    expect(aiRestTekst({ gebruikt: 17, max: 18, rest: 1 })).toBe("Nog 1 AI-beoordeling vandaag");
    expect(aiRestTekst({ gebruikt: 20, max: 18, rest: 0 })).toContain("staff kijkt");
  });
});
