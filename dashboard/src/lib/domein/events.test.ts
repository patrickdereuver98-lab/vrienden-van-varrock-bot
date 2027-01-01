import { describe, expect, it } from "vitest";

import { doelVan, datumInTekst, eenheid, herhaalProbleem, legePlekTussen, liveKop, liveStandUit, looptEnKomt, metSoort, nietsGepland, parsePrijzen, prijsRegels, prijzenUit, scoreTekst, staffKiestWinnaar, statusNu } from "./events";
import { lokaalNaarUtc, utcNaarLokaalVeld } from "./tijd";

describe("prijzen", () => {
  it("leest komma's, puntkomma's en regels", () => {
    expect(parsePrijzen("10M gp, 5M gp\n2M gp;; ")).toEqual(["10M gp", "5M gp", "2M gp"]);
    expect(parsePrijzen("")).toEqual([]);
    expect(parsePrijzen(Array.from({ length: 60 }, (_, i) => `${i}M`).join(","))).toHaveLength(50);
  });
  it("zet gelijke prijzen vanaf plek 4 op één regel en ziet een lege plek ertussen", () => {
    expect(prijsRegels(["10M", "5M", "5M", "1M", "1M", "1M", "Bond"]).map((r) => `${r.plek} ${r.prijs}`))
      .toEqual(["1 10M", "2 5M", "3 5M", "4 t/m 6 1M", "7 Bond"]);
    expect(legePlekTussen(["10M", "", "2M"])).toBe(true);
    expect(legePlekTussen(["10M", "", ""])).toBe(false);
  });

  it("leest prijzen uit de database", () => {
    expect(prijzenUit(["10M", "", 3, null])).toEqual(["10M"]);
    expect(prijzenUit(null)).toEqual([]);
    // Een bingo mag plek 2 overslaan: de prijs voor plek 3 schuift dan niet op.
    expect(prijzenUit(["10M", "", "2M", ""])).toEqual(["10M", "", "2M"]);
  });
});

describe("live stand", () => {
  it("toont alleen leden met voortgang, maximaal 10", () => {
    const regels = Array.from({ length: 12 }, (_, i) => ({ positie: i + 1, rsn: `Lid${i}`, gained: 12 - i }));
    const s = liveStandUit({ regels: [...regels, { positie: 13, rsn: "Nul", gained: 0 }], deelnemers: 12 });
    expect(s?.regels).toHaveLength(10);
    expect(liveStandUit(null)).toBeNull();
    expect(liveStandUit({})).toEqual({ regels: [], deelnemers: 0, eind: false });
  });
  it("kop groeit mee", () => {
    expect(liveKop(2)).toBe("Live top 2");
    expect(liveKop(0)).toBe("Live stand");
    expect(eenheid("BOTW")).toBe("kc");
    expect(eenheid("SOTW")).toBe("XP");
    expect(eenheid("LOS", "zulrah")).toBe("kc");
    expect(eenheid("LOS", "fishing")).toBe("XP");
  });
});

describe("los event", () => {
  it("heet precies zoals staff het noemt", () => {
    expect(metSoort("LOS", "Verstoppertje")).toBe("Verstoppertje");
    expect(metSoort("BOTW", "Zulrah-week")).toBe("[BOTW] Zulrah-week");
    expect(doelVan({ type: "LOS", metric: "" })).toBe("Eigen event");
    expect(doelVan({ type: "LOS", metric: "zulrah" })).toBe("Zulrah");
  });
});

describe("wat loopt er nu", () => {
  const nu = new Date("2026-12-22T12:00:00Z");
  const ev = (naam: string, status: string, start: string, eind: string, type = "BOTW", metric = "zulrah") =>
    ({ naam, type, metric, status, starts_at: `2026-12-${start}:00Z`, ends_at: `2026-12-${eind}:00Z` });

  it("kijkt naar de tijden, ook als de bot de status nog niet heeft bijgewerkt", () => {
    expect(statusNu(ev("a", "gepland", "22T11:00", "23T11:00"), nu)).toBe("actief");
    expect(statusNu(ev("a", "gepland", "22T13:00", "23T11:00"), nu)).toBe("gepland");
    expect(statusNu(ev("a", "actief", "21T11:00", "22T11:00"), nu)).toBe("uitslag");
    expect(statusNu(ev("a", "actief", "21T11:00", "22T11:00", "LOS", ""), nu)).toBe("afgelopen");
    expect(statusNu(ev("a", "geannuleerd", "22T11:00", "23T11:00"), nu)).toBe("geannuleerd");
  });

  it("splitst in lopend (eerst wat het eerst eindigt) en binnenkort", () => {
    const { loopt, komt } = looptEnKomt([
      ev("later", "gepland", "26T11:00", "27T11:00"), ev("straks", "gepland", "23T11:00", "24T11:00"),
      ev("lang", "actief", "20T11:00", "30T11:00"), ev("net begonnen", "gepland", "22T11:59", "23T11:00"),
      ev("weg", "annuleren", "22T11:00", "23T11:00"), ev("wacht", "actief", "20T11:00", "22T11:30"),
    ], nu);
    expect(loopt.map((e) => e.naam)).toEqual(["wacht", "net begonnen", "lang"]);
    expect(komt.map((e) => e.naam)).toEqual(["straks", "later"]);
  });
});

describe("tijd terug naar een invoerveld", () => {
  it("is het omgekeerde van lokaalNaarUtc, ook in de zomer", () => {
    expect(utcNaarLokaalVeld("2026-12-20T19:00:00Z")).toBe("2026-12-20T20:00");
    expect(utcNaarLokaalVeld(lokaalNaarUtc("2026-07-05T20:00"))).toBe("2026-07-05T20:00");
  });
});

describe("eigen event met prijzen", () => {
  it("staff kiest de winnaar alleen zonder boss of skill en met prijzen", () => {
    expect(staffKiestWinnaar({ type: "LOS", metric: "", prijzen: ["10M gp"] })).toBe(true);
    expect(staffKiestWinnaar({ type: "LOS", metric: "", prijzen: [] })).toBe(false);
    expect(staffKiestWinnaar({ type: "LOS", metric: "callisto", prijzen: ["10M gp"] })).toBe(false);
    expect(staffKiestWinnaar({ type: "BOTW", metric: "callisto", prijzen: ["10M gp"] })).toBe(false);
  });
  it("toont geen score als er niets te tellen viel", () => {
    expect(scoreTekst("LOS", "", 0)).toBe("—");
    expect(scoreTekst("LOS", "callisto", 12)).toBe("12 kc");
  });
});

describe("nietsGepland", () => {
  const nu = new Date("2026-12-28T12:00:00Z");
  const e = (starts_at: string, ends_at: string, status = "gepland") => ({ status, starts_at, ends_at });
  it("kijkt een week vooruit", () => {
    expect(nietsGepland([], [], nu)).toBe(true);
    expect(nietsGepland([e("2027-01-02T19:00:00Z", "2027-01-09T19:00:00Z")], [], nu)).toBe(false);
    expect(nietsGepland([e("2027-01-06T19:00:00Z", "2027-01-09T19:00:00Z")], [], nu)).toBe(true);
    expect(nietsGepland([e("2026-12-20T19:00:00Z", "2026-12-29T19:00:00Z", "actief")], [], nu)).toBe(false);
  });
  it("telt geannuleerd en voorbij niet mee, een bingo wel", () => {
    expect(nietsGepland([e("2026-12-30T19:00:00Z", "2026-12-31T19:00:00Z", "geannuleerd"),
      e("2026-12-01T19:00:00Z", "2026-12-08T19:00:00Z")], [{ status: "concept" }], nu)).toBe(true);
    expect(nietsGepland([], [{ status: "actief" }], nu)).toBe(false);
    expect(nietsGepland([], [{ status: "concept", start_op: "2026-12-30T19:00:00Z" }], nu)).toBe(false);
  });
});

describe("elke week herhalen", () => {
  it("vindt een datum in de tekst, maar geen weekdag of tijd", () => {
    expect(datumInTekst("Vrijdag 2 januari om 20:00")).toBe("2 januari");
    expect(datumInTekst("Kom op 02-01!")).toBe("02-01");
    expect(datumInTekst("Start 2-1-2027")).toBe("2-1-2027");
    expect(datumInTekst("Vanavond gaan we los")).toBe("Vanavond");
    for (const goed of ["3-5 spelers", "Kans van 1/50", "24/7 gezellig", "Elke zondag morgen koffie", "Elke zondagmorgen"]) expect(datumInTekst(goed)).toBeNull();
    expect(datumInTekst("Elke vrijdag om 20:00 op world 444, 3 decent teams, 40+ combat")).toBeNull();
  });
  it("mag alleen bij een kort eigen event", () => {
    const start = new Date("2027-01-01T19:00:00Z");
    const uur = (n: number) => new Date(start.getTime() + n * 3_600_000);
    expect(herhaalProbleem("LOS", start, uur(2), "Elke vrijdag")).toBeNull();
    expect(herhaalProbleem("BOTW", start, uur(2), "")?.veld).toBe("herhaal");
    expect(herhaalProbleem("LOS", start, uur(24 * 7), "Elke week")?.veld).toBe("eind");
    expect(herhaalProbleem("LOS", start, uur(2), "Morgen!")?.veld).toBe("aankondiging");
    expect(herhaalProbleem("LOS", start, uur(2), "")?.veld).toBe("aankondiging");
    expect(herhaalProbleem("LOS", start, uur(2), "Elke vrijdag", { herinnering: "Vanavond!" })).toBeNull();
    expect(herhaalProbleem("LOS", start, uur(2), "Elke vrijdag", { herinnering: "Op 8 januari" })?.veld).toBe("tekst_herinnering");
  });
});
