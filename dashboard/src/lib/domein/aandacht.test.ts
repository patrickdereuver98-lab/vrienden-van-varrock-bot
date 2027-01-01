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
    expect(aandachtspunten({ ...rustig, rankupsTeLaat: 2 })[0].titel).toBe("2 leden hebben genoeg dagen voor een hogere rank");
  });
});

describe("bingo", () => {
  it("meldt screenshots die op nakijken wachten", () => {
    const p = aandachtspunten({ ...rustig, bingoTeBeoordelen: 2 });
    expect(p[0].titel).toBe("2 bingo-screenshots wachten op nakijken");
    expect(aandachtspunten({ ...rustig, bingoTeBeoordelen: 0 })).toEqual([]);
  });
});

describe("werk dat wacht", () => {
  const basis: AandachtInvoer = {
    botOnline: true, botOoitGezien: true, testmodus: false, testkanaal: true, syncAchter: false,
    laatsteSyncMislukt: null, rankupsTeLaat: 0, kanalenZonderId: [], wachtendeAanvragen: 0,
    eventsZonderUitslag: [], womSleutel: true,
  };

  it("rank-ups afvinken en prijzen krijgen elk een punt met een link", () => {
    const p = aandachtspunten({ ...basis, rankupsAfvinken: 2, prijzenOpen: 3 });
    expect(p.map((x) => x.id)).toEqual(["afvinken", "prijzen"]);
    expect(p[0].titel).toBe("2 rank-ups wachten op afvinken");
    expect(p[1].titel).toBe("3 prijzen moeten nog uitgekeerd worden");
  });

  it("elke Wheel of Pets-uitkering krijgt een eigen punt met naam en bedrag", () => {
    const p = aandachtspunten({ ...basis, wielUitkeringen: [{ id: "a", naam: "Sir henk", pet: "Phoenix", prijs: "5.000.000 gp" }] });
    expect(p).toEqual([expect.objectContaining({ titel: "Uitkering: Sir henk, 5.000.000 gp", uitleg: "Wheel of Pets-winnaar (Phoenix)" })]);
  });

  it("niets te doen = geen punten", () => {
    expect(aandachtspunten({ ...basis, rankupsAfvinken: 0, prijzenOpen: 0 })).toEqual([]);
  });
});

describe("groepen en directe links", () => {
  const basis: AandachtInvoer = {
    botOnline: true, botOoitGezien: true, testmodus: false, testkanaal: true, syncAchter: false,
    laatsteSyncMislukt: null, rankupsTeLaat: 0, kanalenZonderId: [], wachtendeAanvragen: 0,
    eventsZonderUitslag: [], womSleutel: true,
  };

  it("deelt punten in: werk voor staff tegenover bot en instellingen", () => {
    const p = aandachtspunten({ ...basis, prijzenOpen: 1, kanalenZonderId: ["gz"], rankupsTeLaat: 1 });
    expect(Object.fromEntries(p.map((x) => [x.id, x.groep]))).toEqual({ rankups: "taak", prijzen: "taak", kanalen: "bot" });
  });

  it("drop-screenshots met 🔎 linken naar het nakijkscherm van het event", () => {
    const p = aandachtspunten({ ...basis, dropTeBeoordelen: [{ id: "e1", titel: "Barrows-event", aantal: 3 }, { id: "e2", titel: "Leeg", aantal: 0 }] });
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ groep: "taak", titel: "3 drop-screenshots wachten op nakijken" });
    expect(p[0].actie).toEqual({ soort: "link", href: "/nakijken?van=e1", label: "Nakijken" });
  });

  it("bingo-screenshots linken naar het nakijkscherm van de bingo", () => {
    const p = aandachtspunten({ ...basis, bingoTeBeoordelen: 1, bingoId: "b1" });
    expect(p[0].actie).toEqual({ soort: "link", href: "/nakijken?van=b1", label: "Nakijken" });
  });

  it("een voorbij drop-event noemt geen Wise Old Man", () => {
    const [drop, botw] = aandachtspunten({ ...basis, eventsZonderUitslag: [
      { id: "d", titel: "Barrows", type: "DROP" }, { id: "b", titel: "Vorkath", type: "BOTW" },
    ] });
    expect(drop.uitleg).not.toContain("Wise Old Man");
    expect(drop.actie).toMatchObject({ href: "/events/d" });
    expect(botw.uitleg).toContain("Wise Old Man");
  });

  it("kanaal-links gaan naar het tabblad Kanalen", () => {
    const p = aandachtspunten({ ...basis, kanalenZonderId: ["gz"] });
    expect(p[0].actie).toMatchObject({ href: "/instellingen?tab=kanalen" });
  });
});

describe("niets gepland", () => {
  it("is werk voor staff, met een link naar Nieuw event", () => {
    expect(aandachtspunten({ ...rustig, nietsGepland: true })).toEqual([expect.objectContaining({
      id: "niets-gepland", groep: "taak", actie: expect.objectContaining({ href: "/events/nieuw" }) })]);
  });
});
