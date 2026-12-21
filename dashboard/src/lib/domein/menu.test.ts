import { describe, expect, it } from "vitest";

import { actieveSectie, menuVoor, sectieTeller } from "./menu";

const gewoon = menuVoor({ admin: false, eigenaar: false });
const eigenaar = menuVoor({ admin: true, eigenaar: true });
const actief = (pad: string, tab: string | null = null) =>
  actieveSectie(gewoon, pad).items.filter((i) => i.actief(pad, tab)).map((i) => i.label);

describe("menu", () => {
  it("zet bingo, prijzen en leaderboard onder Events", () => {
    expect(actieveSectie(gewoon, "/bingo/abc").sleutel).toBe("events");
    expect(actieveSectie(gewoon, "/winnaars").sleutel).toBe("events");
    expect(actieveSectie(gewoon, "/events/instellingen").sleutel).toBe("events");
    expect(actieveSectie(gewoon, "/rankups").sleutel).toBe("leden");
    expect(actieveSectie(gewoon, "/").sleutel).toBe("overzicht");
  });

  it("kiest precies één tabblad", () => {
    expect(actief("/events")).toEqual(["Lopend"]);
    expect(actief("/events", "voorstellen")).toEqual(["Voorstellen"]);
    expect(actief("/events/123e4567")).toEqual(["Alle events"]);
    expect(actief("/events/instellingen")).toEqual(["Instellingen"]);
    expect(actief("/events/stemmen")).toEqual(["Stemmen"]);
    expect(actief("/winnaars")).toEqual(["Prijzen"]);
    expect(actief("/winnaars", "hall")).toEqual(["Leaderboard"]);
    expect(actief("/bingo/abc")).toEqual(["Bingo"]);
  });

  it("toont AI alleen aan de eigenaar en Gebruikers alleen aan admins", () => {
    const bot = (m: typeof gewoon) => m.find((s) => s.sleutel === "bot")!.items.map((i) => i.href);
    expect(bot(gewoon)).not.toContain("/ai");
    expect(bot(gewoon)).not.toContain("/gebruikers");
    expect(bot(eigenaar)).toContain("/ai");
    expect(bot(eigenaar)).toContain("/gebruikers");
  });

  it("telt open werk per onderdeel op", () => {
    const events = gewoon.find((s) => s.sleutel === "events")!;
    expect(sectieTeller(events, { drops: 2, voorstellen: 1, prijzen: 3, rankups: 9 })).toBe(6);
  });
});
