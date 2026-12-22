import { describe, expect, it } from "vitest";

import { rangschik, vasteTreffers, zoekScore } from "./snelzoek";

describe("snel zoeken", () => {
  it("vindt pagina's op titel en op extra woorden", () => {
    expect(vasteTreffers("kanaal")[0].href).toBe("/instellingen?tab=kanalen");
    expect(vasteTreffers("barrows").map((t) => t.titel)).toContain("Nieuw drop-event");
    expect(vasteTreffers("")).toEqual([]);
  });

  it("toont de AI-instellingen alleen aan de eigenaar", () => {
    expect(vasteTreffers("gemini").map((t) => t.href)).not.toContain("/ai");
    expect(vasteTreffers("gemini", 6, true).map((t) => t.href)).toContain("/ai");
  });

  it("vindt eventonderdelen onder Events", () => {
    expect(vasteTreffers("leaderboard")[0].href).toBe("/winnaars?tab=leaderboard");
    expect(vasteTreffers("eventmeldingen")[0].href).toBe("/instellingen?tab=events");
  });

  it("zet een titel die met de invoer begint bovenaan", () => {
    const [eerste] = vasteTreffers("lo");
    expect(eerste.titel).toBe("Logboek");
  });

  it("scoort begin, woordbegin, midden en extra", () => {
    const t = { soort: "lid" as const, titel: "Iron Eieren", href: "/", extra: ["was Ezel"] };
    expect(zoekScore(t, "iron")).toBe(0);
    expect(zoekScore(t, "eie")).toBe(1);
    expect(zoekScore(t, "ron")).toBe(2);
    expect(zoekScore(t, "ezel")).toBe(3);
    expect(zoekScore(t, "xyz")).toBeNull();
  });

  it("houdt leden voor events en begin voor midden", () => {
    const uit = rangschik([
      { soort: "event", titel: "Zulrah-week", href: "/e" },
      { soort: "lid", titel: "Mazul", href: "/a" },
      { soort: "lid", titel: "Zulu", href: "/b" },
    ], "zul");
    expect(uit.map((t) => t.titel)).toEqual(["Zulu", "Mazul", "Zulrah-week"]);
  });
});
