import { describe, expect, it } from "vitest";

import { emojiId, isEmoji, parseReacties, stelReactiesVoor, uitslag, variabelen, vulIn } from "./templates";

describe("templates", () => {
  it("vindt variabelen en vult ze in", () => {
    const t = "- [Dag] + [Tijd]\n- In [World] op [Dag]";
    expect(variabelen(t)).toEqual(["Dag", "Tijd", "World"]);
    expect(vulIn(t, { Dag: "zaterdag", Tijd: " 20:00 ", World: "" })).toBe("- zaterdag + 20:00\n- In [World] op zaterdag");
  });

  it("herkent emoji", () => {
    expect(isEmoji("<:VVV:1081190829416263740>")).toBe(true);
    expect(isEmoji("⚔️")).toBe(true);
    expect(isEmoji("✅")).toBe(true);
    expect(isEmoji("abc")).toBe(false);
    expect(isEmoji("<:x:12>")).toBe(false);
  });

  it("leest reacties en weigert tekst", () => {
    expect(parseReacties("✅\n<:zalcano:1340318113887158272>  ✅")).toEqual({ reacties: ["✅", "<:zalcano:1340318113887158272>"], fout: null });
    expect(parseReacties("✅ ja").fout).toMatch(/geen emoji/);
  });

  it("stelt reacties voor uit optie-regels, niet uit kopjes", () => {
    const inhoud = "Hoi <:VVV:1081190829416263740>\n🗓 **Wanneer?**\n<:wintertodt:1340317720406655037> Wintertodt\n⚔️ Barbarian Assault\n🗒 **Info**";
    expect(stelReactiesVoor(inhoud)).toEqual(["<:wintertodt:1340317720406655037>", "⚔️"]);
  });

  it("geeft het emoji-id en de uitslag", () => {
    expect(emojiId("<a:dans:1081190829416263740>")).toBe("1081190829416263740");
    expect(emojiId("✅")).toBeNull();
    expect(uitslag({ reacties: ["a", "b"], stemmen: { a: 2, b: 5 } })).toEqual({
      rijen: [{ emoji: "a", stemmen: 2 }, { emoji: "b", stemmen: 5 }], totaal: 7, max: 5,
    });
  });
});
