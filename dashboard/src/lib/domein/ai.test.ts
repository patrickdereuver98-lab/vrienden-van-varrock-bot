import { describe, expect, it } from "vitest";

import { controleerVoorbeeld, isCorrectie, isHerkenning } from "./ai";

describe("AI-voorbeelden", () => {
  it("herkenning vraagt een oordeel, tekstvoorbeelden niet", () => {
    expect(isHerkenning("bingo")).toBe(true);
    expect(isHerkenning("aankondiging")).toBe(false);
    expect(controleerVoorbeeld({ soort: "bingo", event_type: "", tekst: "Pet telt ook", oordeel: "" })).toMatch(/wel of niet/);
    expect(controleerVoorbeeld({ soort: "bingo", event_type: "", tekst: "Pet telt ook", oordeel: "goed" })).toBeNull();
    expect(controleerVoorbeeld({ soort: "aankondiging", event_type: "BOTW", tekst: "Hallo", oordeel: "" })).toBeNull();
    expect(controleerVoorbeeld({ soort: "aankondiging", event_type: "XYZ", tekst: "Hallo", oordeel: "" })).toMatch(/event-type/);
    expect(controleerVoorbeeld({ soort: "iets", event_type: "", tekst: "Hallo", oordeel: "" })).toMatch(/Kies/);
    expect(controleerVoorbeeld({ soort: "99", event_type: "", tekst: "  ", oordeel: "" })).toMatch(/voorbeeldbericht/);
  });

  it("alleen een echte aanpassing telt als correctie", () => {
    expect(isCorrectie("Hallo  daar", "Hallo daar\n")).toBe(false);
    expect(isCorrectie("Hallo daar", "Hallo jullie")).toBe(true);
    expect(isCorrectie("Hallo", "")).toBe(false);
    expect(isCorrectie(null, "Eigen tekst")).toBe(false);  // AI schreef niets: geen correctie
  });
});
