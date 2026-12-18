import { describe, expect, it } from "vitest";

import { netteMax, perMaand, perRank, perWeek } from "./statistiek";

const tiers = [
  { name: "Bulwark", sort_order: 2, min_days: 30, is_auto: true, is_endpoint: false, discord_role_id: null },
  { name: "Protector", sort_order: 1, min_days: 0, is_auto: true, is_endpoint: false, discord_role_id: null },
];

describe("statistiek", () => {
  const nu = new Date("2026-12-17T12:00:00Z"); // donderdag

  it("telt per week vanaf maandag, oudste eerst", () => {
    const p = perWeek(["2026-12-14T08:00:00Z", "2026-12-17T08:00:00Z", "2026-12-13T22:30:00Z", "2026-01-01T00:00:00Z"], 3, nu);
    expect(p.map((x) => x.waarde)).toEqual([0, 1, 2]); // zo 13-12 23:30 NL valt in de week van 7 dec
    expect(p[2].label).toBe("nu");
    expect(p[1].detail).toBe("Week van 7 dec t/m 13 dec");
  });

  it("telt per maand en negeert lege datums", () => {
    const p = perMaand(["2026-12-01", "2026-11-30", null, "2025-12-01"], 3, nu);
    expect(p.map((x) => [x.label, x.waarde])).toEqual([["okt", 0], ["nov", 1], ["dec", 1]]);
  });

  it("verdeelt per rank in ladder-volgorde met onbekend apart", () => {
    const p = perRank(["Bulwark", "Protector", "Bulwark", null, "Raar"], tiers);
    expect(p.map((x) => [x.label, x.waarde])).toEqual([["Protector", 1], ["Bulwark", 2], ["Onbekend", 2]]);
  });

  it("kiest een nette asmaximum", () => {
    expect(netteMax(0)).toBe(5);
    expect(netteMax(7)).toBe(10);
    expect(netteMax(23)).toBe(25);
    expect(netteMax(51)).toBe(100);
  });
});

