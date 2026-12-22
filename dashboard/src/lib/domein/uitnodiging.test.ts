import { describe, expect, it } from "vitest";

import { BOT_RECHTEN, botRechten, controleerServer, uitnodigingsLink } from "./uitnodiging";

describe("botRechten", () => {
  it("telt elk recht één keer mee", () => {
    const bits = BOT_RECHTEN.map((r) => r.bit);
    expect(new Set(bits).size).toBe(bits.length);
    expect(botRechten()).toBe("2252083620727888");
  });
  it("vraagt geen beheerder- of kick/ban-rechten", () => {
    const totaal = BigInt(botRechten());
    // kick (1), ban (2), beheerder (3), server beheren (5)
    for (const bit of [1, 2, 3, 5]) expect(totaal & (BigInt(1) << BigInt(bit))).toBe(BigInt(0));
  });
});

describe("uitnodigingsLink", () => {
  it("bouwt de link met scopes en rechten", () => {
    const url = new URL(uitnodigingsLink("123456789012345678")!);
    expect(url.origin + url.pathname).toBe("https://discord.com/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("123456789012345678");
    expect(url.searchParams.get("scope")).toBe("bot applications.commands");
    expect(url.searchParams.get("permissions")).toBe(botRechten());
    expect(url.searchParams.has("guild_id")).toBe(false);
  });
  it("kiest de server vooraf als die bekend is", () => {
    const url = new URL(uitnodigingsLink("123456789012345678", "987654321098765432")!);
    expect(url.searchParams.get("guild_id")).toBe("987654321098765432");
  });
  it("geeft niets zonder geldige id", () => {
    expect(uitnodigingsLink(null)).toBeNull();
    expect(uitnodigingsLink("abc")).toBeNull();
  });
});

describe("controleerServer", () => {
  const servers = [{ id: "1074589106308399184", naam: "VvV" }, { id: "1130921926882250812", naam: "Test" }];
  it("geeft de gekozen server terug", () => {
    expect(controleerServer("1074589106308399184", servers).naam).toBe("VvV");
  });
  it("weigert een server waar de bot niet in zit", () => {
    expect(() => controleerServer("123", servers)).toThrow(/Kies een server/);
    expect(() => controleerServer("", [])).toThrow();
  });
});
