import { describe, expect, it } from "vitest";

import { leesIndeling, STANDAARD, verplaats } from "./kolommen";

describe("kolomindeling", () => {
  it("valt terug op de standaard bij kapotte invoer", () => {
    expect(leesIndeling(null)).toBe(STANDAARD);
    expect(leesIndeling("{kapot")).toBe(STANDAARD);
  });
  it("houdt RSN vooraan en zichtbaar, en vult nieuwe kolommen aan", () => {
    const i = leesIndeling(JSON.stringify({ volgorde: ["dagen", "rsn", "weg"], verborgen: ["rsn", "rank"], breedtes: { dagen: 120, rank: 5 } }));
    expect(i.volgorde.slice(0, 2)).toEqual(["rsn", "dagen"]);
    expect(i.volgorde).toHaveLength(STANDAARD.volgorde.length);
    expect(i.verborgen).toEqual(["rank"]);
    expect(i.breedtes).toEqual({ dagen: 120 });
  });
  it("verplaatst naar links en naar rechts, maar nooit voor RSN", () => {
    expect(verplaats(["rsn", "rank", "niveau", "dagen"], "dagen", "rank")).toEqual(["rsn", "dagen", "rank", "niveau"]);
    expect(verplaats(["rsn", "rank", "niveau", "dagen"], "rank", "dagen")).toEqual(["rsn", "niveau", "dagen", "rank"]);
    expect(verplaats(["rsn", "rank"], "rank", "rsn")).toEqual(["rsn", "rank"]);
  });
});
