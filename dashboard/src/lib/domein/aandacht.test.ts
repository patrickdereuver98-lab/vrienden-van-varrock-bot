import { describe, expect, it } from "vitest";

import { aandachtspunten, type AandachtInvoer } from "./aandacht";

const rustig: AandachtInvoer = {
  botOnline: true, botOoitGezien: true, testmodus: false, testkanaal: true, syncAchter: false, laatsteSyncMislukt: null,
  rankupsTeLaat: 0, kanalenZonderId: [], wachtendeAanvragen: 0, eventsZonderUitslag: [], womSleutel: true,
};

describe("aandachtspunten", () => {
  it("is leeg als alles loopt", () => {
    expect(aandachtspunten(rustig)).toEqual([]);
  });

  it("waarschuwt hard als de testmodus aan staat zonder testkanaal", () => {
    const p = aandachtspunten({ ...rustig, testmodus: true, testkanaal: false });
    expect(p[0]).toMatchObject({ id: "testkanaal", ernst: "fout" });
  });

  it("zet een offline bot bovenaan", () => {
    const p = aandachtspunten({ ...rustig, botOnline: false, testmodus: true, rankupsTeLaat: 3 });
    expect(p[0].id).toBe("bot");
    expect(p.map((x) => x.id)).toEqual(["bot", "rankups", "test"]);
  });

  it("biedt bij een rate limit geen knop aan, bij een andere fout wel", () => {
    const limiet = aandachtspunten({ ...rustig, laatsteSyncMislukt: "WOM-limiet bereikt (429)", womSleutel: false });
    expect(limiet[0].actie).toBeUndefined();
    expect(limiet[0].uitleg).toContain("API-sleutel");
    const anders = aandachtspunten({ ...rustig, laatsteSyncMislukt: "WOM /groups/1 gaf status 500" });
    expect(anders[0].actie).toMatchObject({ soort: "taak", taak: "wom_sync" });
  });

  it("maakt technische foutmeldingen leesbaar", () => {
    const p = aandachtspunten({ ...rustig, laatsteSyncMislukt: "WOM /groups/24359 niet bereikbaar na 4 pogingen" });
    expect(p[0].uitleg).toBe("Wise Old Man was niet bereikbaar. Probeer het straks opnieuw.");
  });

  it("toont een achterstallige sync niet dubbel naast een mislukte", () => {
    const p = aandachtspunten({ ...rustig, syncAchter: true, laatsteSyncMislukt: "time-out" });
    expect(p.filter((x) => x.id.startsWith("sync"))).toHaveLength(1);
  });

  it("telt enkelvoud en meervoud goed", () => {
    expect(aandachtspunten({ ...rustig, wachtendeAanvragen: 1 })[0].titel).toBe("1 aanvraag wacht op goedkeuring");
    expect(aandachtspunten({ ...rustig, rankupsTeLaat: 2 })[0].titel).toBe("2 leden hebben recht op een rank-up");
  });
});

describe("bingo", () => {
  it("meldt screenshots die op beoordeling wachten", () => {
    const p = aandachtspunten({ ...rustig, bingoTeBeoordelen: 2 });
    expect(p[0].titel).toBe("2 bingo-screenshots wachten op beoordeling");
    expect(aandachtspunten({ ...rustig, bingoTeBeoordelen: 0 })).toEqual([]);
  });
});
