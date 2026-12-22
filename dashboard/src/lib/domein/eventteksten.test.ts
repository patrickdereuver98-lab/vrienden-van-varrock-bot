import { describe, expect, it } from "vitest";

import { leesEventTeksten, onbekendWoord, tekstenVoor } from "./eventteksten";

describe("eventteksten", () => {
  it("een event zonder stand heeft alleen de startherinnering", () => {
    expect(tekstenVoor("").map((t) => t.sleutel)).toEqual(["herinnering_start"]);
    expect(tekstenVoor("vorkath")).toHaveLength(3);
  });

  it("bewaart alleen wat is ingevuld en laat andere sleutels staan", () => {
    const uit = leesEventTeksten("vorkath", (s) => (s === "uitslag" ? " Gz {winnaar}!\r\n " : ""), { start: "x", herinnering_einde: "oud" });
    expect(uit).toEqual({ start: "x", uitslag: "Gz {winnaar}!" });
  });
});

describe("onbekendWoord", () => {
  it("laat alleen het invulwoord van dat bericht toe", () => {
    expect(onbekendWoord("uitslag", "Gz {winnaar}")).toBeNull();
    expect(onbekendWoord("uitslag", "Gz {leider}")).toBe("{leider}");
  });
});
