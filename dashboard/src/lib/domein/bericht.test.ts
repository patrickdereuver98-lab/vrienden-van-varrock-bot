import { describe, expect, it } from "vitest";

import { controleerInvoer, invoerVanEvent, knip, LEGE_INVOER, lengte, leesInvoer, onderwerpen, maakConceptInvoer, metEigenEmoji, ontbrekendeOpties, type BerichtInvoer } from "./bericht";
import { isEmoji } from "./templates";

const optie = (naam: string, emoji = "", groep = "PvM") => ({ groep, naam, emoji, metric: null });
const EIGEN = ["<:nex:925471543746781282>", "<:corporeal_beast:1340318794803052575>"];
const poll: BerichtInvoer = { ...LEGE_INVOER, soort_event: "PvM-event", stemmen: true, wanneer: "2026-12-27T20:00", world: "330",
  opties: [optie("Nex"), optie("Zulrah"), optie("Corporeal Beast", "⚔️")] };

describe("bericht laten schrijven", () => {
  it("geeft elke stemoptie een eigen emoji", () => {
    const uit = metEigenEmoji([...poll.opties, optie("Dubbel", "⚔"), optie("Eigen keus", "1️⃣")], EIGEN).map((o) => o.emoji);
    expect(uit).toEqual(["<:nex:925471543746781282>", "2️⃣", "⚔️", "3️⃣", "1️⃣"]);
    const veel = metEigenEmoji(Array.from({ length: 20 }, (_, i) => optie(`x${i}`)), []).map((o) => o.emoji);
    expect(new Set(veel).size).toBe(20);
    expect(veel.every(isEmoji)).toBe(true);
  });

  it("maakt feiten, letterlijke opties en een vaste tekst", () => {
    const c = maakConceptInvoer(poll, EIGEN);
    expect(c.feiten).toContain("- Waar leden op kunnen stemmen: Nex, Zulrah, Corporeal Beast");
    expect(c.feiten).toMatch(/- Start: zondag 27 december.* 20:00/);
    expect(c.feiten).not.toContain("Prijzen");
    expect(c.opties_tekst).toBe("<:nex:925471543746781282> Nex\n1️⃣ Zulrah\n⚔️ Corporeal Beast");
    expect(c.vaste_tekst).toContain(c.opties_tekst);
    expect(c.vaste_tekst).toContain("world 330");
    expect(ontbrekendeOpties(c.vaste_tekst, c.opties)).toEqual([]);
    expect(ontbrekendeOpties("⚔ Corp", c.opties)).toEqual(["Nex", "Zulrah"]);
    const los = maakConceptInvoer({ ...poll, stemmen: false, soort_event: "Boss of the Week" }, EIGEN);
    expect([los.opties_tekst, los.event_type]).toEqual(["", "BOTW"]);
  });

  it("vult zich vanuit een event, met de eigen optie als die er is", () => {
    const keuzes = onderwerpen([{ groep: "PvM-bosses", naam: "KBD", emoji: "🐉", metric: "king_black_dragon" }]);
    expect(keuzes.filter((k) => k.metric === "king_black_dragon")).toHaveLength(1);
    expect(keuzes.some((k) => k.metric === "zulrah")).toBe(true);
    const e = { type: "BOTW", title: "KBD-week", metric: "king_black_dragon", starts_at: "2026-12-27T19:00:00Z", ends_at: "2027-01-03T19:00:00Z", prijzen: ["10M", "5M"] };
    expect(invoerVanEvent(e, keuzes)).toMatchObject({ soort_event: "Boss of the Week", wanneer: "2026-12-27T20:00", prijzen: "1. 10M, 2. 5M", opties: [{ naam: "KBD", emoji: "🐉" }] });
    expect(invoerVanEvent({ ...e, type: "LOS", metric: "" }, keuzes)).toMatchObject({ soort_event: "Clan-event", opties: [] });
  });

  it("controleert en leest de invoer", () => {
    expect(controleerInvoer(LEGE_INVOER)?.[0]).toBe("soort_event");
    expect(controleerInvoer({ ...poll, opties: [optie("Nex")] })?.[0]).toBe("zoek-onderwerp");
    expect(controleerInvoer({ ...poll, einde: "2026-12-27T19:00" })?.[0]).toBe("einde");
    expect(controleerInvoer(poll)).toBeNull();
    expect(leesInvoer(null)).toEqual(LEGE_INVOER);
    expect(leesInvoer({ soort_event: 3, opties: [{ naam: "" }, { naam: "Nex" }, 4], stemmen: "ja" }))
      .toEqual({ ...LEGE_INVOER, opties: [{ groep: "Opties", naam: "Nex", emoji: "", metric: null }] });
  });

  it("telt en knipt een emoji als één teken", () => {
    expect(lengte("a🎉b")).toBe(3);
    expect(knip("a🎉b", 2)).toBe("a🎉");
    expect(leesInvoer({ wens: "x".repeat(599) + "🎉🎉" }).wens.endsWith("x🎉")).toBe(true);
  });
});
