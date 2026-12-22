import { describe, expect, it } from "vitest";

import { mutatieLijst, netteMax, perMaand, perRank, perWeek, telMutaties } from "./statistiek";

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

  it("telt mutaties uit de syncs binnen de periode", () => {
    const runs = [
      { started_at: "2026-12-16T12:00:00Z", details: { nieuw: 1, teruggekeerd: 1, niet_meer_in_wom: 0 } },
      { started_at: "2026-12-15T12:00:00Z", details: { nieuw: 0, niet_meer_in_wom: 3, vertrokken: 0 } }, // overgeslagen
      { started_at: "2026-12-14T12:00:00Z", details: { niet_meer_in_wom: 2 } }, // oude run zonder `vertrokken`
      { started_at: "2026-12-01T12:00:00Z", details: { nieuw: 5, niet_meer_in_wom: 5 } }, // buiten 7 dagen
      { started_at: "2026-12-16T13:00:00Z", details: null },
    ];
    expect(telMutaties(runs, 7, nu)).toEqual({ erbij: 2, weg: 2 });
    expect(telMutaties(runs, 30, nu)).toEqual({ erbij: 7, weg: 7 });
  });

  it("geeft de namen achter erbij en weg, nieuwste eerst", () => {
    const runs = [
      { started_at: "2026-12-14T12:00:00Z", details: { nieuw: 1, erbij: [{ id: "m1", rsn: "Jan" }], weg: [] } },
      { started_at: "2026-12-16T12:00:00Z", details: { erbij: [{ id: "m2", rsn: "Piet", terug: true }], weg: [{ id: "m3", rsn: "Kees" }, { id: "m4" }] } },
      { started_at: "2026-12-15T12:00:00Z", details: { nieuw: 1 } }, // oude run zonder namen
      { started_at: "2026-12-15T13:00:00Z", details: null },
    ];
    expect(mutatieLijst(runs).map((m) => [m.soort, m.rsn, m.terug])).toEqual([
      ["erbij", "Piet", true], ["weg", "Kees", false], ["erbij", "Jan", false],
    ]);
  });
});

