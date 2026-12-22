import { describe, expect, it } from "vitest";

import { berichtSleutel, leesImport, raadSoort, raadType, splitsBerichten } from "./ai-import";

const teksten = (t: string) => splitsBerichten(t).map((b) => b.tekst);

describe("berichten splitsen", () => {
  it("op een regel met streepjes; lege regels in een bericht blijven staan", () => {
    expect(teksten("Hoi Vrienden\n\n\nBOTW!\n---\nTweede\r\n=====\nDerde\n---\n")).toEqual(["Hoi Vrienden\n\n\nBOTW!", "Tweede", "Derde"]);
  });

  it("op de koppen die Discord meekopieert", () => {
    const t = "Patrick — 12-12-2026 20:00\nHoi Vrienden!\n\nStart — 14-12-2026 20:30\nTot dan (bewerkt)\n"
      + "[20:05]\nNog een bericht\nJan [VVV] — gisteren om 9:15\nLaatste\nPiet\n — \n01/02/2026 8:05 PM\nOp drie regels";
    expect(teksten(t)).toEqual(["Hoi Vrienden!\n\nStart — 14-12-2026 20:30\nTot dan", "Nog een bericht", "Laatste", "Op drie regels"]);
    expect(teksten("[20:01] Patrick: Eerste\n[20:02] Patrick: Tweede")).toEqual(["Eerste", "Tweede"]);
  });

  it("anders op twee lege regels, en één lege regel splitst niet", () => {
    expect(teksten("A\n\nB\n\n\nC")).toEqual(["A\n\nB", "C"]);
    expect(teksten("  \n ")).toEqual([]);
  });
});

describe("niets kwijtraken", () => {
  it("een datum of programma in een aankondiging is geen kop", () => {
    for (const t of ["Wanneer?\nZaterdag — 14-12-2026 20:00\nKom!", "Schema:\n[20:00] Verzamelen: bij de GE\n[20:30] Start",
      "🗓 Einde — 14-12-2026 20:00\nTot dan", "Boss — 20:00\nKom!"]) expect(teksten(t)).toEqual([t]);
  });

  it("wat als kop is weggehaald, blijft zichtbaar", () => {
    expect(splitsBerichten("Zulrah — 14-12-2026 20:00\nKom!")).toEqual([{ tekst: "Kom!", kop: "Zulrah — 14-12-2026 20:00" }]);
  });

  it("namen met 'van' en berichten van vandaag zonder datum", () => {
    expect(teksten("Patrick van Dijk — 13-12-2026 20:00\nEen\nVrienden van Varrock — 14-12-2026 20:00\nTwee\nPatrick van Dijk — 20:15\nDrie"))
      .toEqual(["Een", "Twee", "Drie"]);
  });
});

describe("raden", () => {
  it("soort: een prijs voor de winnaar is nog geen uitslag", () => {
    expect(raadSoort("Nieuwe BOTW! De winnaar krijgt 10m.")).toBe("aankondiging");
    expect(raadSoort("Jan heeft de BOTW gewonnen, gz!")).toBe("uitslag");
    expect(raadSoort("Nog 30 minuten!")).toBe("herinnering_einde");
    expect(raadSoort("Het event begint over 30 minuten")).toBe("herinnering_start");
  });

  it("type, en bij twijfel algemeen", () => {
    expect(raadType("Boss of the Week: Zulrah")).toBe("BOTW");
    expect(raadType("SOTW fishing")).toBe("SOTW");
    expect(raadType("BOTW en SOTW")).toBe("");
    expect(raadType("Barrows-avond")).toBe("DROP");
  });

  it("sleutel en formulier lezen", () => {
    expect(berichtSleutel(" Hoi \n Jan ")).toBe(berichtSleutel("hoi jan"));
    expect(leesImport("kapot")).toEqual([]);
    expect(leesImport('[{"soort":"99","tekst":" Gz "},3]')).toEqual([{ soort: "99", event_type: "", tekst: "Gz" }]);
  });
});
