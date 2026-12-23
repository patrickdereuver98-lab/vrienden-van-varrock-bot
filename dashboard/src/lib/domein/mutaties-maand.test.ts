import { describe, expect, it } from "vitest";

import { mutatiesPerMaand, type SyncRun } from "./statistiek";

const m = (started_at: string, soort: "nieuw" | "vertrokken"): SyncRun => ({ started_at, details: { [soort]: 1 } });

describe("mutatiesPerMaand", () => {
  it("telt per Nederlandse kalendermaand, nieuwste eerst", () => {
    const uit = mutatiesPerMaand(
      [m("2026-12-05T10:00:00Z", "nieuw"), m("2026-11-30T23:30:00Z", "vertrokken"), m("2026-11-02T10:00:00Z", "nieuw")],
      3, new Date("2026-12-23T08:00:00Z"));
    expect(uit).toEqual([
      { maand: "dec", erbij: 1, weg: 1 }, { maand: "nov", erbij: 1, weg: 0 }, { maand: "okt", erbij: 0, weg: 0 },
    ]);
  });
});
