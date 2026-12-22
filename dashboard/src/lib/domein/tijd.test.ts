import { describe, expect, it } from "vitest";

import { leesTijd } from "./tijd";

describe("leesTijd", () => {
  it("leest 24-uursnotatie en weigert de rest", () => {
    expect([leesTijd("20:00"), leesTijd("9.30"), leesTijd("2359")]).toEqual(["20:00", "09:30", "23:59"]);
    expect([leesTijd("24:00"), leesTijd("8 PM"), leesTijd("20")]).toEqual([null, null, null]);
    expect(leesTijd("20", true)).toBe("20:00");
  });
});
