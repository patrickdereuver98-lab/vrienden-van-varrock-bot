import { describe, expect, it } from "vitest";

import { aanvulling, kiesEmoji, voegSamen, zoekMetrics, type Onderwerp } from "./onderwerp";

describe("onderwerp", () => {
  it("vindt bosses en skills op een stuk van de naam", () => {
    expect(zoekMetrics("zulr")[0]).toMatchObject({ metric: "zulrah", soort: "boss" });
    expect(zoekMetrics("fish")[0]).toMatchObject({ metric: "fishing", soort: "skill" });
    expect(zoekMetrics("")).toEqual([]);
  });

  it("herkent afkortingen en vult aan", () => {
    expect(zoekMetrics("cox")[0].metric).toBe("chambers_of_xeric");
    expect(zoekMetrics("tob")[0].metric).toBe("theatre_of_blood");
    expect(zoekMetrics("kbd")[0].metric).toBe("king_black_dragon");
    expect(aanvulling("Zul", ["Zulrah"])).toBe("rah");
    expect(aanvulling("rah", ["Zulrah"])).toBe("");
  });

  it("toont dezelfde naam maar één keer", () => {
    const o = (naam: string, soort: Onderwerp["soort"]): Onderwerp => ({ naam, soort, metric: null, icoon: null });
    expect(voegSamen([o("Zulrah", "boss")], [o("zulrah", "wiki"), o("Coal", "wiki")], [o("Coal", "item")]).map((x) => x.soort))
      .toEqual(["boss", "item"]);
  });

  it("kiest een eerder gebruikte of eigen emoji, anders een vrij cijfer", () => {
    const eerder = [{ groep: "Bosses", naam: "Zulrah", emoji: "🐍" }];
    expect(kiesEmoji("zulrah", eerder, [], [])).toBe("🐍");
    expect(kiesEmoji("Wintertodt", [], ["<:wintertodt:123456789012345678>"], [])).toBe("<:wintertodt:123456789012345678>");
    expect(kiesEmoji("Coal", [], [], ["1️⃣"])).toBe("2️⃣");
  });
});
