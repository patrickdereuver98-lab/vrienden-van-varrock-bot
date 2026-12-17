import { describe, expect, it } from "vitest";

import {
  controleerGebruikersnaam, controleerWachtwoord, internEmail, loginNaarEmail, naamUitDiscord, normaliseerGebruikersnaam,
  toonNaam, vrijeNaam,
} from "./accounts";

describe("accounts", () => {
  it("normaliseert en controleert gebruikersnamen", () => {
    expect(normaliseerGebruikersnaam("  Zezima ")).toBe("zezima");
    expect(controleerGebruikersnaam("zezima")).toBeNull();
    expect(controleerGebruikersnaam("b_o.b-1")).toBeNull();
    expect(controleerGebruikersnaam("ab")).not.toBeNull();
    expect(controleerGebruikersnaam("met spatie")).not.toBeNull();
    expect(controleerGebruikersnaam("x".repeat(25))).not.toBeNull();
    expect(controleerGebruikersnaam("a@b")).not.toBeNull();
  });

  it("controleert wachtwoorden", () => {
    expect(controleerWachtwoord("lang-genoeg-1", "lang-genoeg-1", "zezima")).toBeNull();
    expect(controleerWachtwoord("kort", "kort", "zezima")).toMatch(/minstens/);
    expect(controleerWachtwoord("zezima-123456", "zezima-123456", "zezima")).toMatch(/gebruikersnaam/);
    expect(controleerWachtwoord("lang-genoeg-1", "lang-genoeg-2", "zezima")).toMatch(/niet gelijk/);
  });

  it("vertaalt inlognaam naar e-mail en terug", () => {
    expect(loginNaarEmail("Zezima")).toBe(internEmail("zezima"));
    expect(loginNaarEmail(" Iemand@Voorbeeld.nl ")).toBe("iemand@voorbeeld.nl");
    expect(toonNaam(internEmail("zezima"))).toBe("zezima");
    expect(toonNaam("iemand@voorbeeld.nl")).toBe("iemand@voorbeeld.nl");
  });
});

describe("discord-namen", () => {
  it("maakt een geldige gebruikersnaam van Discord-gegevens", () => {
    expect(naamUitDiscord({ name: "Zezima#0" })).toBe("zezima");
    expect(naamUitDiscord({ full_name: "Mr. Woox 🦀" })).toBe("mr._woox");
    expect(naamUitDiscord({})).toBe("discord");
    expect(naamUitDiscord({ name: "a".repeat(40) })).toMatch(/^[a-z0-9_.-]{2,32}$/); // regel uit de database
  });
  it("kiest een vrije variant", () => {
    expect(vrijeNaam("woox", new Set())).toBe("woox");
    expect(vrijeNaam("woox", new Set(["woox", "woox-2"]))).toBe("woox-3");
  });
});
