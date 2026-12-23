import { describe, expect, it } from "vitest";

import { discordLabel, koppelRijen, rsnProbleem, vrijeDiscord, zoekDiscord, type DiscordLid } from "./koppelen";

const d = (id: string, naam: string, weergavenaam = naam): DiscordLid => ({ discord_id: id, naam, weergavenaam, server_sinds: null });
const lid = (id: string, rsn: string, extra = {}) => ({
  id, rsn, discord_id: null as string | null, status: "koppeling_nodig", current_rank: "Protector", joined_clan_at: "2026-12-01", ...extra,
});
const v = (member_id: string, discord_id: string, score: number) => ({ member_id, discord_id, score, reden: "zelfde naam" });

describe("koppelen", () => {
  it("zet de beste match bovenaan en laat nurses, vertrokken en gekoppelde leden weg", () => {
    const leden = [lid("a", "Zonder"), lid("b", "Zwak"), lid("c", "Sterk"), lid("n", "Alt", { current_rank: "Nurse" }),
      lid("w", "Weg", { status: "verlaten" }), lid("g", "Klaar", { discord_id: "9", status: "actief" })];
    const vrij = vrijeDiscord([d("1", "x"), d("2", "y"), d("9", "bezet")], leden);
    expect(vrij.map((x) => x.discord_id)).toEqual(["1", "2"]);
    const rijen = koppelRijen(leden, [v("b", "1", 55), v("c", "2", 95), v("a", "9", 90)], vrij);
    expect(rijen.map((r) => r.lid.rsn)).toEqual(["Sterk", "Zwak", "Zonder"]);
    expect(rijen[0].suggesties[0].sterk).toBe(true);
    expect(rijen[2].suggesties).toEqual([]); // die Discord is al van een ander
  });

  it("vindt iemand op label, gebruikersnaam, ID of unieke bijnaam", () => {
    const lijst = [d("111", "piet", "Piet P"), d("222", "jan1", "Jan"), d("333", "jan2", "Jan")];
    expect(zoekDiscord(discordLabel(lijst[1]), lijst)?.discord_id).toBe("222");
    expect(zoekDiscord("@PIET", lijst)?.discord_id).toBe("111");
    expect(zoekDiscord("piet p", lijst)?.discord_id).toBe("111");
    expect(zoekDiscord("333", lijst)?.discord_id).toBe("333");
    expect(zoekDiscord("jan", lijst)).toBeNull();
    expect(zoekDiscord("", lijst)).toBeNull();
  });

  it("keurt alleen een mogelijke RSN goed", () => {
    expect(rsnProbleem("Iron Piet_1")).toBeNull();
    expect(rsnProbleem("veel te lange naam")).not.toBeNull();
    expect(rsnProbleem("<script>")).not.toBeNull();
  });
});
