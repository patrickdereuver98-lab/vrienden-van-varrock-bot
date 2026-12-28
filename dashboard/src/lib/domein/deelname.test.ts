import { describe, expect, it } from "vitest";

import { deelnamePerLid, type DeelnameBron, type LidNamen } from "./deelname";

const nu = new Date("2026-12-28T12:00:00Z");
const leden: LidNamen[] = [
  { id: "m1", discord_id: "d1", status: "actief", member_accounts: [{ rsn: "Zezima" }] },
  { id: "m2", discord_id: "d2", status: "actief", member_accounts: [{ rsn: "Anna" }] },
];
const event = (deel: Partial<DeelnameBron["events"][number]>) => ({
  id: "a", type: "BOTW", title: "Vorkath", status: "afgelopen",
  starts_at: "2026-12-10T12:00:00Z", ends_at: "2026-12-17T12:00:00Z", final_standings: null, ...deel,
});
const leeg: DeelnameBron = { events: [], aanmeldingen: [], drops: [], bingos: [] };
const titels = (bron: Partial<DeelnameBron>, id: string, winnaars: Parameters<typeof deelnamePerLid>[1] = []) =>
  (deelnamePerLid({ ...leeg, ...bron }, winnaars, leden, [], nu).get(id) ?? []).map((m) => m.titel);

describe("deelnamePerLid", () => {
  it("telt alleen wie iets haalde in de eindstand, en winnaars van oude events", () => {
    const stand = [{ positie: 1, rsn: "Zezima", gained: 5 }, { positie: 2, rsn: "Anna", gained: 0 }];
    expect(titels({ events: [event({ final_standings: stand })] }, "m1")).toEqual(["Vorkath"]);
    expect(titels({ events: [event({ final_standings: stand })] }, "m2")).toEqual([]);
    const winst = { event_type: "BOTW", event_titel: "Vorkath", metric: "vorkath", geeindigd_op: "2026-12-17T12:00:00Z",
      positie: 1, rsn: "anna", gained: 3, event_id: "a" };
    expect(titels({ events: [event({})] }, "m2", [winst])).toEqual(["Vorkath"]);
  });

  it("telt aanmeldingen en drops één keer, maar niet bij geplande of geannuleerde events", () => {
    const bron = {
      events: [event({ type: "LOS", title: "Mass" }), event({ id: "b", title: "Later", starts_at: "2026-12-30T12:00:00Z" }),
        event({ id: "c", title: "Weg", status: "geannuleerd" })],
      aanmeldingen: ["a", "b", "c"].map((event_id) => ({ event_id, discord_id: "d1" })),
      drops: [{ event_id: "a", member_id: "m1", discord_id: "d1" }, { event_id: "a", member_id: null, discord_id: "d2" }],
    };
    expect(titels(bron, "m1")).toEqual(["Mass"]);
    expect(titels(bron, "m2")).toEqual(["Mass"]);
  });

  it("telt bingoteams, behalve bij een bingo die uit de uitslagen is gehaald", () => {
    const bingo = { titel: "Bingo", gestart_op: "2026-12-20T12:00:00Z", geeindigd_op: "2026-12-22T12:00:00Z", status: "afgelopen",
      bingo_teams: [{ leden: ["d1", "d1"] }, { leden: null }] };
    expect(titels({ bingos: [bingo] }, "m1")).toEqual(["Bingo"]);
    expect(titels({ bingos: [{ ...bingo, geeindigd_op: null }] }, "m1")).toEqual([]);
  });

  it("zet het nieuwste vooraan", () => {
    const stand = [{ rsn: "Zezima", gained: 1 }];
    expect(titels({ events: [event({ final_standings: stand }),
      event({ id: "b", title: "Nieuwer", starts_at: "2026-12-20T12:00:00Z", final_standings: stand })] }, "m1")).toEqual(["Nieuwer", "Vorkath"]);
  });
});
