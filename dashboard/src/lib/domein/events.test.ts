import { describe, expect, it } from "vitest";

import { eenheid, liveKop, liveStandUit, parsePrijzen, prijzenUit } from "./events";
import { lokaalNaarUtc, utcNaarLokaalVeld } from "./tijd";

describe("prijzen", () => {
  it("leest komma's, puntkomma's en regels", () => {
    expect(parsePrijzen("10M gp, 5M gp\n2M gp;; ")).toEqual(["10M gp", "5M gp", "2M gp"]);
    expect(parsePrijzen("")).toEqual([]);
    expect(parsePrijzen(Array.from({ length: 12 }, (_, i) => `${i}M`).join(","))).toHaveLength(10);
  });
  it("leest prijzen uit de database", () => {
    expect(prijzenUit(["10M", "", 3, null])).toEqual(["10M"]);
    expect(prijzenUit(null)).toEqual([]);
  });
});

describe("live stand", () => {
  it("toont alleen leden met voortgang, maximaal 10", () => {
    const regels = Array.from({ length: 12 }, (_, i) => ({ positie: i + 1, rsn: `Lid${i}`, gained: 12 - i }));
    const s = liveStandUit({ regels: [...regels, { positie: 13, rsn: "Nul", gained: 0 }], deelnemers: 12 });
    expect(s?.regels).toHaveLength(10);
    expect(liveStandUit(null)).toBeNull();
    expect(liveStandUit({})).toEqual({ regels: [], deelnemers: 0, eind: false });
  });
  it("kop groeit mee", () => {
    expect(liveKop(2)).toBe("Live top 2");
    expect(liveKop(0)).toBe("Live stand");
    expect(eenheid("BOTW")).toBe("kc");
    expect(eenheid("SOTW")).toBe("XP");
  });
});

describe("tijd terug naar een invoerveld", () => {
  it("is het omgekeerde van lokaalNaarUtc, ook in de zomer", () => {
    expect(utcNaarLokaalVeld("2026-12-20T19:00:00Z")).toBe("2026-12-20T20:00");
    expect(utcNaarLokaalVeld(lokaalNaarUtc("2026-07-05T20:00"))).toBe("2026-07-05T20:00");
  });
});
