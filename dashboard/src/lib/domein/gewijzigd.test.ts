import { describe, expect, it } from "vitest";

import { alleenGewijzigd, GEWIJZIGD, gewijzigdeVelden } from "./gewijzigd";
import { liveOverzicht } from "./instellingen";
import { ladderVeld, leesLadder, type RankTier } from "./ranks";
import { teamsAfdruk } from "./teamindeling";

const formulier = (waarde?: string) => {
  const fd = new FormData();
  if (waarde !== undefined) fd.set(GEWIJZIGD, waarde);
  return fd;
};

describe("alleen wat staff wijzigde", () => {
  it("leest de namen en valt zonder of met een kapotte lijst terug op alles", () => {
    expect(gewijzigdeVelden(formulier('["a","b",3]'))).toEqual(new Set(["a", "b"]));
    expect(gewijzigdeVelden(formulier("[]"))).toEqual(new Set());
    expect(gewijzigdeVelden(formulier())).toBeNull();
    expect(gewijzigdeVelden(formulier("{stuk"))).toBeNull();
  });

  it("laat een veld dat een collega intussen aanpaste met rust", () => {
    const waarden = { channel_ranks: "oud", channel_events: "nieuw" };
    expect(alleenGewijzigd(waarden, new Set(["channel_events"]))).toEqual({ channel_events: "nieuw" });
    expect(alleenGewijzigd(waarden, null)).toEqual(waarden);
  });

  it("houdt in de rank-ladder wat er nu staat als een veld niet is meegestuurd", () => {
    const tiers = [
      { name: "Beginner", sort_order: 1, is_auto: true, min_days: 10, discord_role_id: "123456789012345678" },
      { name: "Corporal", sort_order: 2, is_auto: true, min_days: 60, discord_role_id: null },
    ] as RankTier[];
    const lees = (v: string) => (v === ladderVeld.dagen("Corporal") ? "90" : null);
    expect(leesLadder(tiers, lees, (t) => t || null)).toEqual({
      wijzigingen: [{ naam: "Corporal", discord_role_id: null, min_days: 90 }],
    });
  });
});

describe("liveOverzicht", () => {
  it("noemt per onderdeel dat aanstaat waar het heen gaat", () => {
    const regels = liveOverzicht({ channel_ranks: "1", channel_bot_logs: "2", feature_bingo: false }, [{ id: "1", naam: "ranks" }, { id: "2", naam: "logs" }]);
    expect(regels).toContain("Rank-ups: #ranks");
    expect(regels).toContain("Nieuwe leden koppelen: #logs");
    expect(regels).toContain("Events: geen kanaal gekozen, dus niets; drop-screenshots in het inleverkanaal van het event");
    expect(regels.join()).not.toContain("Bingo");
  });
});

describe("teamsAfdruk", () => {
  const team = { id: "a", naam: "Rood", rol_id: null, leden: ["2", "1"] };
  it("is gelijk bij een andere volgorde en anders bij een wijziging", () => {
    const b = { ...team, id: "b" };
    expect(teamsAfdruk([team, b])).toBe(teamsAfdruk([b, { ...team, leden: ["1", "2"] }]));
    expect(teamsAfdruk([team])).not.toBe(teamsAfdruk([{ ...team, leden: ["1"] }]));
  });
});
