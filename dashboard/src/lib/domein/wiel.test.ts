import { describe, expect, it } from "vitest";

import { categorieenVan, alsGp, configUit, gpBedrag, uiterlijk, WINNAAR_BERICHT, zoekPets } from "./wiel";

describe("wiel", () => {
  it("vult ontbrekende instellingen aan en houdt de grenzen aan", () => {
    expect(configUit(null)).toEqual({ elke_maanden: 1, aankondig_dagen: 7, prijs: "5.000.000 gp", rol_id: "", rol_id_skilling: "", bericht: WINNAAR_BERICHT });
    expect(configUit({ elke_maanden: 99, aankondig_dagen: "", rol_id: "abc" }))
      .toMatchObject({ elke_maanden: 12, aankondig_dagen: 7, rol_id: "" });
  });
  it("zet de vaste categorieën vooraan", () => {
    const pets = ["Zelf", "Skilling", "PvM"].map((categorie) => ({ naam: categorie, categorie, actief: true }));
    expect(categorieenVan(pets)).toEqual(["PvM", "Skilling", "Zelf"]);
  });
  it("zoekt pets, ook zonder leestekens en 'Pet '", () => {
    const pets = ["Pet Snakeling", "Vet'ion Jr.", "Olmlet", "Sraracha"];
    expect(zoekPets(pets, "vetion")).toEqual(["Vet'ion Jr."]);
    expect(zoekPets(pets, "s").slice(0, 2)).toEqual(["Pet Snakeling", "Sraracha"]);
    expect(zoekPets(["Prince Black Dragon", "Olmlet"], "king black")).toEqual(["Prince Black Dragon"]);
    expect(zoekPets(pets, "")).toHaveLength(4);
  });
});

describe("uiterlijk", () => {
  it("is een maand na de draai om 20:00 Nederlandse tijd", () => {
    expect(uiterlijk("2027-03-24T09:30:00Z", 1)?.toISOString()).toBe("2027-04-24T18:00:00.000Z");
    expect(uiterlijk("2027-01-31T12:00:00Z", 1)?.toISOString()).toBe("2027-02-28T19:00:00.000Z");
    expect(uiterlijk("2027-01-31T12:00:00Z", 0)).toBeNull();
  });
});

describe("gpBedrag", () => {
  it("leest bedragen en telt ze weer netjes op", () => {
    expect([gpBedrag("5.000.000 gp"), gpBedrag("5m"), gpBedrag("2,5m"), gpBedrag("2.5m"), gpBedrag("0"), gpBedrag("een pet")])
      .toEqual([5_000_000, 5_000_000, 2_500_000, 2_500_000, null, null]);
    expect(alsGp(10_000_000)).toBe("10.000.000 gp");
  });
});
