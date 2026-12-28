import { describe, expect, it } from "vitest";

import { actueel, backupCheck, dashboardCheck, geminiCheck, metBotControle, totaal, uitvalCheck, type Check } from "./koppelingen";

const ok: Check = { naam: "Wise Old Man", staat: "ok", detail: "Groep bereikbaar" };
const sinds = (iso: string) => iso.slice(11, 16);

describe("metBotControle", () => {
  it("laat een goede live controle staan als de bot niets meldt", () => {
    expect(metBotControle(ok, { staat: "ok", detail: null, storing_sinds: null }, sinds)).toBe(ok);
    expect(metBotControle(ok, undefined, sinds)).toBe(ok);
  });
  it("neemt een storing van de bot over", () => {
    const c = metBotControle(ok, { staat: "storing", detail: "Time-out.", storing_sinds: "2026-12-19T07:10:00Z" }, sinds);
    expect(c.staat).toBe("probleem");
    expect(c.detail).toBe("De bot meldt een storing sinds 07:10: Time-out.");
  });
});

describe("geminiCheck", () => {
  it("onderscheidt geen bot, geen sleutel, storing en ok", () => {
    expect(geminiCheck(true, false, undefined).staat).toBe("onbekend");
    expect(geminiCheck(false, true, undefined).staat).toBe("optioneel");
    expect(geminiCheck(true, true, { staat: "storing", detail: "Time-out", storing_sinds: null }).staat).toBe("probleem");
    expect(geminiCheck(true, true, { staat: "ok", detail: null, storing_sinds: null }).detail).toContain("gelukt");
  });
});

describe("dashboardCheck", () => {
  it("geen fouten is ok, losse fouten let op, storing is een probleem", () => {
    expect(dashboardCheck(0, null, undefined).staat).toBe("ok");
    expect(dashboardCheck(1, "Fout op /leden: x", undefined).detail).toBe("1 fout in de laatste 24 uur, laatste: Fout op /leden: x. Zie het logboek.");
    expect(dashboardCheck(5, null, { staat: "storing", detail: "5 fouten", storing_sinds: null }).staat).toBe("probleem");
  });
});

describe("backupCheck", () => {
  it("oud is een probleem, niet ingesteld een aandachtspunt", () => {
    const bot = (staat: "ok" | "storing" | "onbekend") => backupCheck({ staat, detail: "x", storing_sinds: null });
    expect([bot("ok"), bot("storing"), bot("onbekend"), backupCheck(undefined)].map((c) => c.staat))
      .toEqual(["ok", "probleem", "optioneel", "onbekend"]);
  });
});

describe("totaal", () => {
  it("het ergste telt", () => {
    expect(totaal([ok])).toBe("ok");
    expect(totaal([ok, { ...ok, staat: "onbekend" }])).toBe("let-op");
    expect(totaal([ok, { ...ok, staat: "probleem" }, { ...ok, staat: "onbekend" }])).toBe("probleem");
  });
});

describe("actueel", () => {
  it("negeert een controle van meer dan 25 minuten oud", () => {
    const nu = Date.parse("2026-12-19T08:00:00Z");
    const c = { staat: "storing" as const, detail: null, storing_sinds: null, laatst_gecontroleerd: "2026-12-19T07:40:00Z" };
    expect(actueel(c, nu)).toBe(c);
    expect(actueel({ ...c, laatst_gecontroleerd: "2026-12-19T07:30:00Z" }, nu)).toBeUndefined();
  });
});

describe("uitvalCheck", () => {
  it("zegt of de melding klaarstaat en waarom niet", () => {
    expect(uitvalCheck(null).staat).toBe("onbekend");
    expect(uitvalCheck({ fout: null }).staat).toBe("ok");
    expect(uitvalCheck({ fout: "De bot mist het recht Webhooks beheren." })).toMatchObject({ staat: "optioneel" });
  });
});
