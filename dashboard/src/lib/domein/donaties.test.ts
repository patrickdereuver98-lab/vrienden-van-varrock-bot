import { describe, expect, it } from "vitest";

import { donatieOverzicht, type DonatieRij } from "./donaties";

describe("donaties voor de ledenomgeving", () => {
  it("geeft alleen naam, bedrag en datum, ook als de rij meer bevat", () => {
    const rij = { wie: "Zezima", bedrag: 5_000_000, created_at: "2026-12-28T14:08:42Z", discord_id: "123456789012345678" };
    expect(donatieOverzicht(373_000_000, [rij as DonatieRij])).toEqual({
      waarde: 373_000_000, tekst: "373M",
      donaties: [{ naam: "Zezima", bedrag: 5_000_000, tekst: "5M", datum: "2026-12-28T14:08:42Z" }],
    });
  });

  it("noemt een donatie zonder naam Onbekend", () => {
    expect(donatieOverzicht(0, [{ wie: " ", bedrag: 1, created_at: "2026-12-28T00:00:00Z" }]).donaties[0].naam).toBe("Onbekend");
  });
});
