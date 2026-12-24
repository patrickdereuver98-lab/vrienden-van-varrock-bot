import { describe, expect, it } from "vitest";

import { splitsInstellingen } from "./instellingen";

describe("splitsInstellingen", () => {
  it("haalt lege sleutels weg en zet de rest, ook false, 0 en lege tekst", () => {
    expect(splitsInstellingen({ a: null, b: false, c: 0, d: "", e: undefined })).toEqual({
      weg: ["a", "e"], zet: [{ key: "b", value: false }, { key: "c", value: 0 }, { key: "d", value: "" }],
    });
  });
});
