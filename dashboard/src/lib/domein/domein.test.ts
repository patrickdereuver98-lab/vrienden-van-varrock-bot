import { describe, expect, it } from "vitest";

import { valideerEvent } from "./events";
import { geheelGetal, parseDiscordId } from "./instellingen";
import { hallOfFame, type Winnaar } from "./leaderboard";
import { metricLabel, normaliseerRsn } from "./osrs";
import { teHogeRank, volgendeRankup, type RankTier } from "./ranks";
import { DEFINITIES, maxLengte, onbekendePlaceholders, vulIn } from "./teksten";
import { dagenTussen, lokaalNaarUtc, toonTijd } from "./tijd";

describe("tijd", () => {
  it("rekent Nederlandse tijd om naar UTC, winter en zomer", () => {
    expect(lokaalNaarUtc("2026-12-20T20:00").toISOString()).toBe("2026-12-20T19:00:00.000Z");
    expect(lokaalNaarUtc("2026-07-20T20:00").toISOString()).toBe("2026-07-20T18:00:00.000Z");
    expect(() => lokaalNaarUtc("morgen")).toThrow();
  });
  it("toont UTC als Nederlandse tijd", () => {
    expect(toonTijd("2026-12-20T19:00:00+00:00")).toBe("20-12-2026 20:00");
    expect(toonTijd(null)).toBe("—");
  });
  it("telt dagen", () => expect(dagenTussen("2026-12-01", "2026-12-31")).toBe(30));
});

describe("events", () => {
  const start = new Date("2026-12-20T19:00:00Z");
  const eind = new Date("2026-12-27T19:00:00Z");
  const nu = new Date("2026-12-19T12:00:00Z");
  it("accepteert geldige events", () => {
    expect(valideerEvent("BOTW", "Zulrah-week", "zulrah", start, eind, nu)).toBeNull();
    // 1 oktober tot 1 november 20:00: 31 dagen, en een uur extra door de wintertijd.
    expect(valideerEvent("BOTW", "Zulrah", "zulrah", new Date("2026-10-01T18:00:00Z"), new Date("2026-11-01T19:00:00Z"),
      new Date("2026-09-30T00:00:00Z"))).toBeNull();
    expect(valideerEvent("SOTW", "Hakweek", "woodcutting", start, eind, nu)).toBeNull();
  });
  it("weigert ongeldige events", () => {
    expect(valideerEvent("BOTW", "x", "woodcutting", start, eind, nu)).toMatch("geen boss");
    expect(valideerEvent("SOTW", "x", "zulrah", start, eind, nu)).toMatch("geen skill");
    for (const m of ["", "zulrah", "woodcutting"]) expect(valideerEvent("LOS", "Verstoppertje", m, start, eind, nu)).toBeNull();
    expect(valideerEvent("LOS", "x", "onzin", start, eind, nu)).toMatch("geen boss of skill");
    expect(valideerEvent("BOTW", " ", "zulrah", start, eind, nu)).toMatch("titel");
    expect(valideerEvent("BOTW", "x", "zulrah", eind, start, nu)).toMatch("na de starttijd");
    expect(valideerEvent("BOTW", "x", "zulrah", start, new Date("2027-02-01T00:00:00Z"), nu)).toMatch("31 dagen");
  });
});

describe("teksten", () => {
  it("vult placeholders in en laat onbekende staan", () => {
    expect(vulIn("Hoi {naam}, {onbekend}!", { naam: "Jan" })).toBe("Hoi Jan, {onbekend}!");
    expect(onbekendePlaceholders("welkom_dm", "{naam} {nam} {nam}")).toEqual(["nam"]);
  });
  it("standaardteksten passen en gebruiken alleen bekende placeholders", () => {
    for (const d of DEFINITIES) {
      expect(onbekendePlaceholders(d.key, d.standaard)).toEqual([]);
      expect(d.standaard.length).toBeLessThanOrEqual(maxLengte(d.key));
    }
  });
});

describe("instellingen", () => {
  it("valideert Discord-ID's en getallen", () => {
    expect(parseDiscordId("")).toBeNull();
    expect(parseDiscordId("<#123456789012345678>")).toBe("123456789012345678");
    expect(() => parseDiscordId("123")).toThrow();
    expect(geheelGetal("60", 5, 1440, "x")).toBe(60);
    expect(() => geheelGetal("3", 5, 1440, "x")).toThrow();
  });
});

describe("osrs", () => {
  it("labels en RSN-normalisatie zoals de bot", () => {
    expect(metricLabel("tztok_jad")).toBe("TzTok-Jad");
    expect(metricLabel("giant_mole")).toBe("Giant Mole");
    expect(normaliseerRsn(" Jan_de-Speler ")).toBe("jan de speler");
  });
});

describe("ranks", () => {
  const tiers: RankTier[] = [
    { name: "Protector", sort_order: 10, min_days: 0, is_auto: true, is_endpoint: false, discord_role_id: null },
    { name: "Bulwark", sort_order: 20, min_days: 30, is_auto: true, is_endpoint: false, discord_role_id: null },
    { name: "Templar", sort_order: 80, min_days: 1095, is_auto: true, is_endpoint: true, discord_role_id: null },
  ];
  const lid = { status: "actief", current_rank: "Protector", joined_clan_at: "2026-12-01", manual_override: false };
  it("bepaalt de volgende rank-up", () => {
    expect(volgendeRankup(lid, tiers, "2026-12-05")).toEqual({ rank: "Bulwark", datum: "2026-12-31" });
    expect(volgendeRankup({ ...lid, manual_override: true }, tiers)).toBeNull();
    expect(volgendeRankup({ ...lid, current_rank: "Templar" }, tiers)).toBeNull();
    expect(volgendeRankup({ ...lid, joined_clan_at: null }, tiers)).toBeNull();
  });
  it("ziet een rank die te hoog is voor de diensttijd", () => {
    const bulwark = { ...lid, current_rank: "Bulwark" };
    expect(teHogeRank(bulwark, tiers, "2026-12-22")).toMatchObject({ hoort: "Protector", datum: "2026-12-31", tekort: 9 });
    expect(teHogeRank(bulwark, tiers, "2026-12-30")?.tekort).toBe(1);
    expect(teHogeRank(bulwark, tiers, "2026-12-31")).toBeNull();
    expect(teHogeRank(lid, tiers, "2026-12-22")).toBeNull();
    // Templar is een eindrank, maar heeft wel een dagengrens.
    expect(teHogeRank({ ...lid, current_rank: "Templar" }, tiers, "2026-12-22")?.hoort).toBe("Protector");
  });
  it("stelt bij verlagen nooit een hogere rank voor, ook als de dagen in de ladder niet oplopen", () => {
    const scheef = tiers.map((t) => (t.name === "Protector" ? { ...t, sort_order: 999 } : t));
    expect(teHogeRank({ ...lid, current_rank: "Bulwark" }, scheef, "2026-12-22")?.hoort).not.toBe("Protector");
  });
  it("noemt een rank niet te hoog bij speciaal, vastgezet, onbekend of vertrokken", () => {
    const nurse: RankTier = { name: "Nurse", sort_order: 110, min_days: null, is_auto: false, is_endpoint: true, discord_role_id: null };
    const bulwark = { ...lid, current_rank: "Bulwark" };
    expect(teHogeRank({ ...lid, current_rank: "Nurse" }, [...tiers, nurse], "2026-12-22")).toBeNull();
    expect(teHogeRank({ ...bulwark, manual_override: true }, tiers, "2026-12-22")).toBeNull();
    expect(teHogeRank({ ...bulwark, joined_clan_at: null }, tiers, "2026-12-22")).toBeNull();
    expect(teHogeRank({ ...bulwark, status: "verlaten" }, tiers, "2026-12-22")).toBeNull();
  });
});

describe("leaderboard", () => {
  const w = (titel: string, dag: number, positie: number, rsn: string): Winnaar => ({
    event_type: "BOTW", event_titel: titel, metric: "zulrah", geeindigd_op: `2026-12-${String(dag).padStart(2, "0")}T19:00:00+00:00`,
    positie, rsn, gained: 10,
  });
  it("telt winsten en podiums, met gedeelde posities", () => {
    const hof = hallOfFame([w("A", 1, 1, "Anna"), w("A", 1, 2, "Bob"), w("B", 8, 1, "bob"), w("B", 8, 2, "Anna"),
      w("C", 15, 3, "Cas")]);
    expect(hof).toEqual([
      { positie: 1, rsn: "Anna", winsten: 1, podiums: 2 },
      { positie: 1, rsn: "bob", winsten: 1, podiums: 2 },
      { positie: 3, rsn: "Cas", winsten: 0, podiums: 1 },
    ]);
  });
});

describe("prefix en bijnaam", () => {
  it("volgt dezelfde regels als de bot", async () => {
    const { controleerBijnaam, controleerPrefix } = await import("./instellingen");
    expect(controleerPrefix("!")).toBeNull();
    expect(controleerPrefix("vvv!")).toBeNull();
    expect(controleerPrefix("")).not.toBeNull();
    expect(controleerPrefix("te-lang")).not.toBeNull();
    expect(controleerPrefix("a b")).not.toBeNull();
    expect(controleerPrefix("/")).not.toBeNull();
    expect(controleerBijnaam("Varrock Bot 🍺")).toBeNull();
    expect(controleerBijnaam("x".repeat(33))).not.toBeNull();
  });
});
