import { describe, expect, it } from "vitest";

import { leesSpeler } from "./speler";

describe("leesSpeler", () => {
  it("haalt skills, top 5 bosses en EHP/EHB uit een WOM-antwoord", () => {
    const skills = Object.fromEntries(["overall", "attack", "strength", "defence", "hitpoints", "ranged", "magic", "prayer", "slayer"]
      .map((s) => [s, { metric: s, level: s === "overall" ? 1500 : 90, experience: 1 }]));
    const bosses = Object.fromEntries(["zulrah", "vorkath", "kraken", "cerberus", "vetion", "obor", "bryophyta"]
      .map((b, i) => [b, { metric: b, kills: [500, 300, 0, 120, 80, 10, 5][i] }]));
    const s = leesSpeler({
      displayName: "Zezima", combatLevel: 113, ehp: 400.4, ehb: 90.6, updatedAt: "2026-12-18T10:00:00Z",
      latestSnapshot: { data: { skills, bosses, computed: { ehp: { value: 410.2 }, ehb: { value: 95.7 } } } },
    })!;
    expect(s).toMatchObject({ naam: "Zezima", combat: 113, totaal: 1500, ehp: 410, ehb: 96 });
    expect(s.skills[0]).toEqual({ skill: "attack", label: "Attack", level: 90 });
    expect(s.skills.some((x) => x.skill === "overall")).toBe(false);
    expect(s.topBosses.map((b) => b.boss)).toEqual(["zulrah", "vorkath", "cerberus", "vetion", "obor"]);
    expect(s.topBosses[4]).toMatchObject({ label: "Obor", kc: 10 });
  });
  it("geeft null zonder snapshot", () => {
    expect(leesSpeler({ displayName: "Nieuw" })).toBeNull();
    expect(leesSpeler(null)).toBeNull();
  });
});
