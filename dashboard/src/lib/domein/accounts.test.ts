import { describe, expect, it } from "vitest";

import { INTERN_DOMEIN, naamUitDiscord, toonNaam, viaDiscord, vrijeNaam } from "./accounts";

describe("accounts", () => {
  it("toont bij een intern adres de gebruikersnaam", () => {
    expect(toonNaam(`zezima@${INTERN_DOMEIN}`)).toBe("zezima");
    expect(toonNaam("iemand@voorbeeld.nl")).toBe("iemand@voorbeeld.nl");
  });
});

describe("viaDiscord", () => {
  const discord = { providers: ["discord"] };

  it("laat een Discord-sessie door", () => {
    expect(viaDiscord([{ method: "oauth", timestamp: 1 }], discord)).toBe(true);
    expect(viaDiscord(["oauth"], discord)).toBe(true);
  });

  it("weigert een wachtwoordsessie, ook op een account met Discord eraan", () => {
    expect(viaDiscord([{ method: "password" }], { providers: ["email", "discord"] })).toBe(false);
    expect(viaDiscord(undefined, discord)).toBe(false);
    expect(viaDiscord([{ method: "oauth" }], { providers: ["email"] })).toBe(false);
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
