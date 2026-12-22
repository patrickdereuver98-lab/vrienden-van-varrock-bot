import { describe, expect, it } from "vitest";

import { conceptHangt, controleerVoorbeeld, isCorrectie, isHerkenning, openConcept, type AiConcept } from "./ai";

const concept = (id: string, status: AiConcept["status"], created_at: string, event_id = "e1"): AiConcept => ({
  id, event_id, status, created_at, wens: null, ai_tekst: null, tekst: null, fout: null, aangevraagd_door: null,
  bijgewerkt_op: created_at,
});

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

  it("toont het nieuwste lopende concept van het event", () => {
    const lijst = [concept("a", "geplaatst", "2026-12-20T09:00"), concept("b", "klaar", "2026-12-20T08:00"),
      concept("c", "schrijven", "2026-12-20T07:00"), concept("d", "klaar", "2026-12-20T10:00", "e2")];
    const nu = Date.parse("2026-12-20T12:00");
    expect(openConcept(lijst, "e1", nu)?.id).toBe("b");  // geplaatst is al lang geleden
    expect(openConcept(lijst, "e1", Date.parse("2026-12-20T09:05"))?.id).toBe("a");  // net geplaatst
    expect(openConcept(lijst, "e3", nu)).toBeNull();
    expect(conceptHangt(lijst[2], nu)).toBe(true);
    expect(conceptHangt(lijst[2], Date.parse("2026-12-20T07:02"))).toBe(false);
    expect(conceptHangt(lijst[1], nu)).toBe(false);
  });
});
