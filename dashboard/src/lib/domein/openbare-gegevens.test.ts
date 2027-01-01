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
    const rij = { joined_clan_at: "2026-03-12", source: "wom", current_rank: null, discord_id: "123456789012345678", notes: "prive",
      member_accounts: [{ rsn: "Oud", is_primary: false }, { rsn: "zezima", is_primary: true }] };
    const uit = openbareGegevens({ ...leeg, leden: [
      rij, { joined_clan_at: null, source: "excel", current_rank: null, member_accounts: [{ rsn: "Anna", is_primary: true }] },
      { joined_clan_at: null, source: "excel", current_rank: null, member_accounts: [] },
    ] }, nu);
    expect(uit.leden).toEqual([
      { naam: "Anna", lid_sinds: null, lid_sinds_geschat: false },
      { naam: "zezima", lid_sinds: "2026-03-12", lid_sinds_geschat: true },
    ]);
  });

  it("geeft de live bingokaart per team zonder namen van inzenders", () => {
    const inzending = { team_id: "t2", vakje_id: "v1", status: "goedgekeurd" as const, item: "Black mask", aantal: 1,
      created_at: "2026-12-27T10:00:00Z", naam: "Jan de Vries", discord_id: "123456789012345678" };
    const uit = openbareGegevens({ ...leeg,
      bingos: [{ id: "b", titel: "Winterbingo", grootte: 2, gestart_op: null, eind_op: null, prijzen: null }],
      kaart: {
        vakjes: [{ id: "v1", positie: 0, naam: "Black mask", aliassen: [], eis: null }],
        teams: [{ id: "t1", naam: "Blauw" }, { id: "t2", naam: "Rood" }], inzendingen: [inzending],
      },
    }, nu);
    expect(uit.bingo?.teams.map((t) => [t.naam, t.vakjes])).toEqual([["Rood", 1], ["Blauw", 0]]);
    expect(uit.bingo?.teams[0].tegels[0]).toEqual({ positie: 0, gehaald: 1, nodig: 1, af: true });
    expect(JSON.stringify(uit)).not.toMatch(/Jan de Vries|123456789012345678/);
  });

  it("toont in testmodus niets dat loopt of klaarstaat", () => {
    const uit = openbareGegevens({ ...leeg, testmodus: true, events: [event({})] }, nu);
    expect([uit.events, uit.bingo]).toEqual([[], null]);
  });

  it("geeft het doel mee, en een bingo na zijn einde loopt niet meer", () => {
    const uit = openbareGegevens({ ...leeg, events: [event({ doel: 100, doel_winnaars: 3 })],
      bingos: [{ id: "b", titel: "Bingo", grootte: 3, gestart_op: null, eind_op: "2026-12-27T11:00:00Z", prijzen: null }] }, nu);
    expect(uit.events.find((e) => e.soort === "Bingo")?.status).toBe("uitslag volgt");
    expect(uit.events.find((e) => e.soort !== "Bingo")).toMatchObject({ doel: 100, doel_winnaars: 3 });
  });

  it("toont wie Berserker en Gnome child is, en geen andere ranks", () => {
    const met = (rsn: string, current_rank: string) =>
      ({ joined_clan_at: null, source: "bot", current_rank, member_accounts: [{ rsn, is_primary: true }] });
    const uit = openbareGegevens({ ...leeg, leden: [met("Zezima", "Berserker"), met("Anna", "Captain")] }, nu);
    expect(uit.achievement_ranks).toEqual([
      { rank: "Berserker", titel: "PvM-winnaar", leden: ["Zezima"] },
      { rank: "Gnome child", titel: "Skilling-winnaar", leden: [] },
    ]);
    expect(JSON.stringify(uit)).not.toContain("Captain");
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

  it("telt na een reset alleen nieuwe winsten in het leaderboard, de uitslagen blijven staan", () => {
    const uit = openbareGegevens({ ...leeg, leaderboardVanaf: "2099-01-01T00:00:00Z", winnaars: [winnaar({})] }, nu);
    expect(uit.leaderboard).toEqual([]);
    expect(uit.uitslagen).toHaveLength(1);
  });

  it("telt de gepakte pets los en toont nooit een Discord-naam", () => {
    const winst = { member_id: null, discord_id: "1", naam: "Discordnaam", rsn: null, pet: "Phoenix", gewonnen_op: "2026-12-24T12:00:00Z", hoofd_rsn: null };
    const uit = openbareGegevens({ ...leeg, wiel: [winst, { ...winst, member_id: "m", pet: "Herbi", hoofd_rsn: "Zezima" }, { ...winst, member_id: "m", pet: "Skotos", hoofd_rsn: "Zezima" }] }, nu);
    expect(uit.wheel_of_pets).toEqual([
      { positie: 1, naam: "Zezima", aantal: 2, pets: ["Herbi", "Skotos"] },
      { positie: 2, naam: "Onbekend", aantal: 1, pets: ["Phoenix"] },
    ]);
    expect(uit.leaderboard).toEqual([]);
    expect(JSON.stringify(uit)).not.toContain("Discordnaam");
  });

  it("geeft van de clanpot alleen het totaal", () => {
    expect(openbareGegevens({ ...leeg, clanpot: 373_000_000 }, nu).clanpot).toEqual({ waarde: 373000000, tekst: "373M" });
  });

  it("vat deze en vorige maand samen, zonder wie de clan heeft verlaten", () => {
    const leden = [{ id: "m1", joined_clan_at: "2026-12-20", source: "bot", current_rank: null, member_accounts: [{ rsn: "Zezima", is_primary: true }] }];
    const mijlpalen = [
      { kind: "level_99", member_id: "m1", skill: "fishing", created_at: "2026-12-05T12:00:00Z" },
      { kind: "max", member_id: "m1", skill: null, created_at: "2026-11-30T23:30:00Z" }, // in Nederland al december
      { kind: "level_99", member_id: "weg", skill: "fishing", created_at: "2026-12-05T12:00:00Z" },
    ];
    const uit = openbareGegevens({ ...leeg, leden, mijlpalen, winnaars: [
      winnaar({}), winnaar({ positie: 2, rsn: "B" }), winnaar({ event_id: "b", event_titel: "Zulrah", geeindigd_op: "2026-11-10T12:00:00Z" }),
    ] }, nu);
    expect(uit.deze_maand.maand).toBe("2026-12");
    expect(uit.deze_maand.mijlpalen.map((m) => [m.naam, m.wat])).toEqual([["Zezima", "99 Fishing"], ["Zezima", "Max"]]);
    expect(uit.deze_maand.winnaars.map((w) => [w.titel, w.namen])).toEqual([["Vorkath", ["Zezima"]]]);
    expect(uit.deze_maand.nieuwe_leden).toEqual(["Zezima"]);
    expect(uit.vorige_maand).toMatchObject({ maand: "2026-11", mijlpalen: [], nieuwe_leden: [], winnaars: [{ titel: "Zulrah" }] });
    expect(openbareGegevens(leeg, new Date("2027-01-05T12:00:00Z")).vorige_maand.maand).toBe("2026-12");
  });
});
