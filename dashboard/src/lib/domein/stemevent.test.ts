import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import {
  bouwStemBericht, controleerOpties, eventSoort, groepeer, normaliseerEmoji, bouwStemming, STEM_INTRO, STEM_STIJL, stemVraag,
  type StemOptie,
} from "./stemevent";

const WT = "<:wintertodt:1340317720406655037>";
const TEMP = "<:tempoross:1340317675506761788>";
const SERVER = [WT, TEMP, "<:Thieving_icon:1084307298140291163>"];

const opties: StemOptie[] = [
  { groep: "Skilling bosses", naam: "Wintertodt", emoji: WT },
  { groep: "Minigames & Activiteiten", naam: "Barbarian Assault", emoji: "⚔️" },
  { groep: "Skilling bosses", naam: "Tempoross", emoji: TEMP },
];

describe("stemevent", () => {
  // De datumtekst laat het jaar alleen weg in het lopende jaar: zet de klok vast.
  beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-01T12:00:00Z")); });
  afterAll(() => { vi.useRealTimers(); });
  it("bouwt het bericht uit precies de gekozen opties, per groep", () => {
    const tekst = bouwStemBericht({
      aanhef: "Hoi", intro: "Stem!", slot: "Tot dan!", wanneer: "2026-12-20T20:00", world: "330", locatie: "Varrock-fontein", extra: "Neem eten mee.", opties,
    });
    expect(tekst).toContain("🗓 **Wanneer?**\n- Zondag 20 december om 20:00\n- We verzamelen in world 330\n- Locatie: Varrock-fontein");
    expect(tekst).toContain(`**Skilling bosses**\n${WT} Wintertodt\n${TEMP} Tempoross`);
    expect(tekst).toContain("**Minigames & Activiteiten**\n⚔️ Barbarian Assault");
    expect(tekst.indexOf("Skilling bosses")).toBeLessThan(tekst.indexOf("Minigames"));
    expect(tekst).toContain("🗒 **Aanvullende informatie**\nNeem eten mee.");
    expect(tekst).not.toContain("Zalcano");
    expect(tekst).not.toMatch(/\[[A-Z]/);
  });

  it("laat lege velden weg", () => {
    const tekst = bouwStemBericht({ aanhef: "", intro: "Stem!", wanneer: "", world: "", locatie: "", extra: "", slot: "", opties });
    expect(tekst.startsWith("Stem!\n\n**Skilling bosses**")).toBe(true);
    expect(tekst).not.toContain("Wanneer");
    expect(tekst).not.toContain("Aanvullende");
  });

  it("maakt van een stemming een poll: oproep en opties, zonder datum of plek", () => {
    const tekst = bouwStemming(STEM_INTRO, opties);
    expect(tekst).toContain(`${STEM_INTRO}\n\n${WT} Wintertodt\n⚔️ Barbarian Assault\n${TEMP} Tempoross\n\nDe optie met`);
    expect(tekst).not.toMatch(/Wanneer|Locatie|Aanvullende|Skilling bosses/);
  });

  it("geeft Gemini de stemopties en de aanvullende informatie", () => {
    expect(stemVraag(" Beginners welkom ", opties).feiten).toEqual([
      STEM_STIJL, "Stemopties: Wintertodt, Barbarian Assault, Tempoross",
      "Aanvullende informatie of wens van de staff: Beginners welkom",
    ]);
    expect(stemVraag("", []).feiten).toEqual([STEM_STIJL]);
  });

  it("groepeert in volgorde van eerste keuze", () => {
    expect(groepeer(opties).map((g) => g.groep)).toEqual(["Skilling bosses", "Minigames & Activiteiten"]);
    expect(groepeer([{ groep: " ", naam: "x", emoji: "⚔️" }])[0].groep).toBe("Opties");
  });

  it("controleert aantal, emoji en dubbele emoji", () => {
    expect(controleerOpties(opties)).toBeNull();
    expect(controleerOpties(opties.slice(0, 1))).toMatch(/minstens 2/);
    expect(controleerOpties([...opties, { groep: "x", naam: "Castle Wars", emoji: "⚔" }])).toMatch(/dezelfde emoji/);
    expect(controleerOpties([...opties, { groep: "x", naam: "Zalcano", emoji: ":zalcano:" }])).toMatch(/geen emoji/);
    const veel = Array.from({ length: 21 }, (_, i) => ({ groep: "g", naam: `o${i}`, emoji: `<:e${i}:1000000000000000${String(i).padStart(3, "0")}>` }));
    expect(controleerOpties(veel)).toMatch(/Maximaal 20/);
  });

  it("zet :naam: om naar een server-emoji", () => {
    expect(normaliseerEmoji(":wintertodt:", SERVER)).toBe(WT);
    expect(normaliseerEmoji("thieving_ICON", SERVER)).toBe(SERVER[2]);
    expect(normaliseerEmoji("⚔️", SERVER)).toBe("⚔️");
    expect(normaliseerEmoji(":onbekend:", SERVER)).toBe(":onbekend:");
  });

  it("kiest BOTW of SOTW voor een metric", () => {
    expect(eventSoort("wintertodt", ["wintertodt"], ["prayer"])).toBe("BOTW");
    expect(eventSoort("prayer", ["wintertodt"], ["prayer"])).toBe("SOTW");
    expect(eventSoort(null, [], [])).toBeNull();
    expect(eventSoort("barbarian_assault", ["wintertodt"], ["prayer"])).toBeNull();
  });
});
