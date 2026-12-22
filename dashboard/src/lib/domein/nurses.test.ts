import { describe, expect, it } from "vitest";

import { controleerMain, mainProbleem, mogelijkeMains, nurseRijen, type LidVoorNurse } from "./nurses";

const lid = (id: string, rank = "Sentry", status = "actief"): LidVoorNurse => ({ id, rsn: `Speler ${id}`, current_rank: rank, status });
const nurse = lid("n1", "Nurse");
const nurse2 = lid("n2", "Nurse");
const main = lid("m1");
const geen = new Map<string, string>();

describe("nurses", () => {
  it("staat een gewone main toe, ook met meerdere nurses", () => {
    expect(controleerMain(nurse, main, geen)).toBeNull();
    expect(controleerMain(nurse, main, new Map([["n2", "m1"]]))).toBeNull();
  });

  it("weigert onbekend, zichzelf, een andere nurse, een gekoppelde alt en een vertrokken lid", () => {
    expect(controleerMain(nurse, null, geen)).toContain("ledenlijst");
    expect(controleerMain(nurse, nurse, geen)).toContain("eigen main");
    expect(controleerMain(nurse, nurse2, geen)).toContain("zelf een nurse");
    expect(controleerMain(nurse, main, new Map([["m1", "m2"]]))).toContain("nog aan een main");
    expect(controleerMain(nurse, main, new Map([["n2", "n1"]]))).toContain("hangen zelf nurses");
    expect(controleerMain(nurse, lid("m1", "Sentry", "verlaten"), geen)).toContain("niet meer in de clan");
    expect(controleerMain(lid("x"), main, geen)).toContain("rank Nurse");
  });

  it("biedt alleen actieve accounts zonder nurse-rank aan als main", () => {
    expect(mogelijkeMains([nurse, main, lid("m0"), lid("m3", "Sentry", "verlaten")], geen).map((l) => l.id)).toEqual(["m0", "m1"]);
  });

  it("zet nurses zonder main bovenaan, dan die met een vertrokken main", () => {
    const weg = lid("m2", "Sentry", "verlaten");
    const n3 = lid("n3", "Nurse");
    const rijen = nurseRijen([nurse, nurse2, n3, main, weg, lid("n4", "Nurse", "verlaten")], new Map([["n1", "m1"], ["n2", "m2"]]));
    expect(rijen.map((r) => [r.nurse.id, r.main?.id ?? null])).toEqual([["n3", null], ["n2", "m2"], ["n1", "m1"]]);
  });

  it("meldt een main die zelf nurse is geworden", () => {
    expect(mainProbleem(nurse2)).toBe("main is nu nurse");
    expect(mainProbleem(main)).toBeNull();
  });
});
