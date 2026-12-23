import { describe, expect, it } from "vitest";

import { alsFormulier, lidWijziging, type LidVelden } from "./lidwijziging";

const lid: LidVelden = { current_rank: "Recruit", joined_clan_at: "2026-01-05", manual_override: false, niveau_override: null };
const gezien = alsFormulier(lid);

describe("lidWijziging", () => {
  it("schrijft niets als staff niets veranderde, ook niet als de bot intussen de rank wijzigde", () => {
    expect(lidWijziging(gezien, gezien, { ...lid, current_rank: "Corporal" })).toEqual({ wijziging: {} });
  });
  it("schrijft alleen wat staff veranderde", () => {
    expect(lidWijziging(gezien, { ...gezien, niveau_override: "endgame", manual_override: "on" }, { ...lid, current_rank: "Corporal" }))
      .toEqual({ wijziging: { niveau_override: "endgame", manual_override: true } });
  });
  it("meldt een conflict als staff de rank wijzigt terwijl die intussen anders is", () => {
    expect(lidWijziging(gezien, { ...gezien, current_rank: "Sergeant" }, { ...lid, current_rank: "Corporal" })).toEqual({ conflict: true });
  });
  it("is geen conflict als de database al heeft wat staff koos", () => {
    expect(lidWijziging(gezien, { ...gezien, current_rank: "Corporal" }, { ...lid, current_rank: "Corporal" })).toEqual({ wijziging: {} });
  });
  it("slaat 'Geen rank' niet op", () => {
    const zonder = { ...lid, current_rank: null };
    expect(lidWijziging(alsFormulier(zonder), alsFormulier(zonder), zonder)).toEqual({ wijziging: {} });
  });
});
