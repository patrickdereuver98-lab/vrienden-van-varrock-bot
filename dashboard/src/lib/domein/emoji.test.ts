import { describe, expect, it } from "vitest";

import { shortcodeTabel, zetEmojisOm, zoekEmoji, type EmojiRij } from "./emoji";
import lijst from "./emojis.json";
import { isEmoji, parseReacties } from "./templates";

const LIJST = lijst as EmojiRij[];
const EIGEN = ["<:wintertodt:1340317720406655037>", "<a:dans:1081190829416263740>"];

describe("gewone emoji", () => {
  it("elke emoji uit de kiezer mag ook als reactie", () => {
    expect(LIJST.length).toBeGreaterThan(1500);
    expect(LIJST.filter((r) => !isEmoji(r[0])).map((r) => r[0])).toEqual([]);
  });

  it("cijfers, vlaggen en samengestelde emoji zijn goed, tekst en meerdere tegelijk niet", () => {
    for (const e of ["1️⃣", "🔟", "🇳🇱", "🏴‍☠️", "👨‍👩‍👧‍👦", "👍🏽", "🏴󠁧󠁢󠁥󠁮󠁧󠁿", "⚔"]) expect(isEmoji(e), e).toBe(true);
    for (const e of ["1", "!!!", "—", "", "🎉🔥", "a🎉"]) expect(isEmoji(e), e).toBe(false);
    expect(parseReacties("1️⃣\n2️⃣").fout).toBeNull();
  });

  it("zoekt op Nederlandse naam, zoekwoord en shortcode", () => {
    expect(zoekEmoji("zwaarden", LIJST).map((r) => r[0])).toContain("⚔️");
    expect(zoekEmoji("feest", LIJST).map((r) => r[0])).toContain("🎉");
    expect(zoekEmoji(":tada:", LIJST).map((r) => r[0])).toContain("🎉");
    expect(zoekEmoji("  ", LIJST)).toEqual([]);
  });

  it("zet :naam: om, laat tijden en bestaande emoji met rust", () => {
    const codes = shortcodeTabel(LIJST);
    const zet = (t: string) => zetEmojisOm(t, EIGEN, codes);
    expect(zet("Feest :tada: met :Wintertodt:!").tekst).toBe("Feest 🎉 met <:wintertodt:1340317720406655037>!");
    expect(zet("<:tada:1340317720406655037> om 20:30:00 <a:dans:1081190829416263740>").tekst)
      .toBe("<:tada:1340317720406655037> om 20:30:00 <a:dans:1081190829416263740>");
    expect(zet(":bestaatniet: hoi")).toEqual({ tekst: ":bestaatniet: hoi", onbekend: [":bestaatniet:"] });
    expect(zet(":dans::tada::tada: feest:fire:").tekst).toBe("<a:dans:1081190829416263740>🎉🎉 feest🔥");
  });
});
