import { describe, expect, it } from "vitest";

import { allePaginas } from "./paginas";

const bron = (aantal: number) => {
  const vragen: [number, number][] = [];
  const haal = async (van: number, tot: number) => {
    vragen.push([van, tot]);
    return Array.from({ length: Math.max(0, Math.min(tot + 1, aantal) - van) }, (_, i) => van + i);
  };
  return { haal, vragen };
};

describe("allePaginas", () => {
  it("haalt alles op voorbij 1000 rijen", async () => {
    const { haal, vragen } = bron(2500);
    expect((await allePaginas(haal)).length).toBe(2500);
    expect(vragen).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
  it("stopt bij het maximum", async () => {
    const { haal, vragen } = bron(5000);
    expect((await allePaginas(haal, 1200)).length).toBe(1200);
    expect(vragen).toEqual([[0, 999], [1000, 1199]]);
  });
});
