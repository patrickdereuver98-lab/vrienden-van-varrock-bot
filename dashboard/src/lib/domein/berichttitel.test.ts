import { describe, expect, it } from "vitest";

import { berichtTitel } from "./bericht";

describe("berichtTitel", () => {
  it("neemt de eerste regel zonder opmaak", () => {
    expect(berichtTitel("\n**Vanavond <:vvv:123456789012345678> CoX**\nOm 20:00")).toBe("Vanavond  CoX");
    expect(berichtTitel("")).toBe("Bericht");
  });
});
