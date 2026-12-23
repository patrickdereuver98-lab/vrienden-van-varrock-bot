import { describe, expect, it } from "vitest";

import osrs from "@/lib/gedeeld/osrs.json";

import { BOSSES, SKILLS, metricLabel } from "./osrs";

describe("keuzelijsten", () => {
  it.each([["skills", SKILLS, osrs.skills], ["bosses", BOSSES, osrs.bosses]])("%s staan op alfabet van de getoonde naam", (_, lijst, bron) => {
    const namen = lijst.map(metricLabel);
    expect(namen).toEqual([...namen].sort((a, b) => a.localeCompare(b, "nl")));
    expect(new Set(lijst)).toEqual(new Set(bron));
  });
});
