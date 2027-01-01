import { describe, expect, it } from "vitest";

import { maatjeProbleem, mogelijkeMaatjes, nieuweLeden, type LidVoorNieuw } from "./nieuw";

const lid = (id: string, deel: Partial<LidVoorNieuw> = {}): LidVoorNieuw => ({
  id, rsn: id, discord_id: null, status: "actief", current_rank: "Protector", joined_clan_at: "2026-12-20", ...deel,
});
const oud = lid("Oud", { joined_clan_at: "2026-01-01" });
const vandaag = "2026-12-28";

describe("nieuwe leden", () => {
  it("toont de laatste 30 dagen, zonder nurses en vertrokken leden", () => {
    const leden = [oud, lid("Anna"), lid("Net", { joined_clan_at: "2026-12-28" }), lid("Grens", { joined_clan_at: "2026-11-28" }),
      lid("Te oud", { joined_clan_at: "2026-11-27" }), lid("Alt", { current_rank: "Nurse" }), lid("Weg", { status: "verlaten" })];
    const uit = nieuweLeden(leden, new Map(), new Map([["Anna", "Oud"]]), vandaag);
    expect(uit.map((r) => [r.lid.rsn, r.dagen, r.maatje?.rsn ?? null])).toEqual([["Net", 0, null], ["Anna", 8, "Oud"], ["Grens", 30, null]]);
    expect(mogelijkeMaatjes(leden, vandaag).map((l) => l.rsn)).toEqual(["Oud", "Te oud"]);
  });

  it("telt alleen events van na het joinen", () => {
    const mee = [{ soort: "LOS", titel: "Nu", datum: "2026-12-22T19:00:00Z" }, { soort: "LOS", titel: "Eerder", datum: "2026-05-01T19:00:00Z" }];
    expect(nieuweLeden([lid("Anna")], new Map([["Anna", mee]]), new Map(), vandaag)[0].meegedaan.map((m) => m.titel)).toEqual(["Nu"]);
  });

  it("weigert een maatje dat niet kan", () => {
    const anna = lid("Anna");
    expect(maatjeProbleem(anna, oud)).toBeNull();
    for (const fout of [null, anna, lid("Weg", { status: "verlaten" }), lid("Alt", { current_rank: "Nurse" })]) {
      expect(maatjeProbleem(anna, fout)).toBeTruthy();
    }
  });
});
