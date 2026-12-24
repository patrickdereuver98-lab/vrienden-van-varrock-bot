import { describe, expect, it } from "vitest";

import { categorieenVan, configUit } from "./wiel";

describe("wiel", () => {
  it("vult ontbrekende instellingen aan en houdt de grenzen aan", () => {
    expect(configUit(null)).toEqual({ elke_maanden: 1, aankondig_dagen: 7, prijs: "5.000.000 gp", rol_id: "" });
    expect(configUit({ elke_maanden: 99, aankondig_dagen: "", rol_id: "abc" }))
      .toMatchObject({ elke_maanden: 12, aankondig_dagen: 7, rol_id: "" });
  });
  it("zet de vaste categorieën vooraan", () => {
    const pets = ["Zelf", "Skilling", "PvM"].map((categorie) => ({ naam: categorie, categorie, actief: true }));
    expect(categorieenVan(pets)).toEqual(["PvM", "Skilling", "Zelf"]);
  });
});
