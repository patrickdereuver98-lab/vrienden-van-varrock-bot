import { describe, expect, it } from "vitest";

import { leesInplanmoment, nogIngepland } from "./inplannen";

const nu = new Date("2026-12-23T12:00:00Z"); // 13:00 in Nederland

describe("leesInplanmoment", () => {
  it("leest Nederlandse tijd, ook in de zomertijd", () => {
    expect(leesInplanmoment("2026-12-24T20:00", nu)).toEqual({ moment: new Date("2026-12-24T19:00:00Z") });
    expect(leesInplanmoment("2026-07-02T20:00", new Date("2026-07-01T00:00:00Z"))).toEqual({ moment: new Date("2026-07-02T18:00:00Z") });
  });
  it("weigert leeg, onzin en niet-bestaande data", () => {
    for (const w of ["", "morgen", "2027-02-30T20:00"]) expect(leesInplanmoment(w, nu)).toHaveProperty("fout");
  });
  it("weigert het verleden en verder dan 60 dagen", () => {
    expect(leesInplanmoment("2026-12-23T13:00", nu)).toHaveProperty("fout");
    expect(leesInplanmoment("2026-12-23T13:01", nu)).toHaveProperty("moment");
    expect(leesInplanmoment("2027-02-21T13:00", nu)).toHaveProperty("moment");
    expect(leesInplanmoment("2027-02-21T13:01", nu)).toHaveProperty("fout");
  });
});

describe("nogIngepland", () => {
  it("geldt tot twee minuten na het moment", () => {
    expect(nogIngepland("2026-12-23T11:59:00Z", nu.getTime())).toBe(true);
    expect(nogIngepland("2026-12-23T11:57:00Z", nu.getTime())).toBe(false);
  });
});
