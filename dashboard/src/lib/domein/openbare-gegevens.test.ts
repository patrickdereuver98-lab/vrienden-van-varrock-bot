import { describe, expect, it } from "vitest";

import type { Winnaar } from "./leaderboard";
import { openbareGegevens, type OpenEvent } from "./openbare-gegevens";

const nu = new Date("2026-12-27T12:00:00Z");
const event = (deel: Partial<OpenEvent>): OpenEvent => ({
  id: "1", type: "BOTW", title: "Zulrah-week", metric: "zulrah", status: "actief",
  starts_at: "2026-12-26T12:00:00Z", ends_at: "2026-12-30T12:00:00Z", prijzen: ["10M"], live_stand: null, ...deel,
});
const winnaar = (deel: Partial<Winnaar>): Winnaar => ({
  event_type: "BOTW", event_titel: "Vorkath", metric: "vorkath", geeindigd_op: "2026-12-20T12:00:00Z",
  positie: 1, rsn: "Zezima", gained: 40, event_id: "a", ...deel,
});
const leeg = { events: [], bingos: [], winnaars: [], clanpot: 0, rsns: ["Zezima", "B"], leden: [] };

describe("openbareGegevens", () => {
  it("geeft lopende en geplande events, geen afgelopen of geannuleerde", () => {
    const uit = openbareGegevens({ ...leeg, events: [
      event({ live_stand: { regels: [{ positie: 1, rsn: "Zezima", gained: 12 }] } }),
      event({ title: "Later", status: "gepland", starts_at: "2026-12-28T12:00:00Z" }),
      event({ title: "Weg", status: "geannuleerd" }),
      event({ title: "Klaar", status: "afgelopen" }),
    ] }, nu);
    expect(uit.events.map((e) => [e.titel, e.status])).toEqual([["Zulrah-week", "loopt"], ["Later", "gepland"]]);
    expect(uit.events[0].stand).toEqual([{ positie: 1, naam: "Zezima", score: 12 }]);
  });

  it("lekt geen wachtwoord, regels, GE-waarden of Discord-gegevens", () => {
    const rij = {
      ...event({ type: "DROP", metric: "", live_stand: { regels: [{ positie: 1, rsn: "Zezima", items: 3, waarde: 999 }] } }),
      wachtwoord: "geheim", regels: { items: [] }, created_by: "123456789012345678",
    };
    const tekst = JSON.stringify(openbareGegevens({ ...leeg, events: [rij] }, nu));
    for (const verboden of ["geheim", "123456789012345678", "999", "wachtwoord", "regels\""]) {
      expect(tekst).not.toContain(verboden);
    }
  });

  it("toont bij een drop-event geen naam die geen bekende RSN is", () => {
    const uit = openbareGegevens({ ...leeg,
      events: [event({ type: "DROP", metric: "", live_stand: { regels: [{ positie: 1, rsn: "Jan de Vries", items: 2 }] } })],
      winnaars: [winnaar({ event_type: "DROP", metric: "", rsn: "Jan de Vries" })],
    }, nu);
    expect(JSON.stringify(uit)).not.toContain("Jan de Vries");
    expect(uit.events[0].stand[0].naam).toBe("Onbekend");
    expect(uit.uitslagen[0].winnaars[0].naam).toBe("Onbekend");
  });

  it("geeft geen score bij een eigen event waarvan staff de winnaar koos", () => {
    const uit = openbareGegevens({ ...leeg, winnaars: [winnaar({ event_type: "LOS", metric: "", gained: 0 })] }, nu);
    expect(uit.uitslagen[0]).toMatchObject({ eenheid: "", winnaars: [{ score: null }] });
  });

  it("geeft de ledenlijst op naam met alleen RSN en join-datum", () => {
    const rij = { joined_clan_at: "2026-03-12", source: "wom", discord_id: "123456789012345678", notes: "prive",
      member_accounts: [{ rsn: "Oud", is_primary: false }, { rsn: "zezima", is_primary: true }] };
    const uit = openbareGegevens({ ...leeg, leden: [
      rij, { joined_clan_at: null, source: "excel", member_accounts: [{ rsn: "Anna", is_primary: true }] },
      { joined_clan_at: null, source: "excel", member_accounts: [] },
    ] }, nu);
    expect(uit.leden).toEqual([
      { naam: "Anna", lid_sinds: null, lid_sinds_geschat: false },
      { naam: "zezima", lid_sinds: "2026-03-12", lid_sinds_geschat: true },
    ]);
  });

  it("zet de nieuwste uitslag vooraan en telt de hall of fame", () => {
    const uit = openbareGegevens({ ...leeg, winnaars: [
      winnaar({ positie: 2, rsn: "B" }), winnaar({}),
      winnaar({ event_id: "b", event_titel: "Nieuwer", geeindigd_op: "2026-12-25T12:00:00Z" }),
    ] }, nu);
    expect(uit.uitslagen.map((u) => u.titel)).toEqual(["Nieuwer", "Vorkath"]);
    expect(uit.uitslagen[1].winnaars.map((w) => w.naam)).toEqual(["Zezima", "B"]);
    expect(uit.leaderboard[0]).toMatchObject({ rsn: "Zezima", winsten: 2 });
  });

  it("geeft van de clanpot alleen het totaal", () => {
    expect(openbareGegevens({ ...leeg, clanpot: 373_000_000 }, nu).clanpot).toEqual({ waarde: 373000000, tekst: "373M" });
  });
});
