// Ledengegevens voor de ledenomgeving van vriendenvv.nl: alleen voor ingelogde clanleden. Net als bij de
// openbare gegevens wordt elk veld hier zelf opgebouwd: nooit Discord-ID's, notities of rijen doorgeven.
import { ACHIEVEMENT_RANKS, hoofdRsn, type OpenLid } from "./openbare-gegevens";
import type { Winnaar } from "./leaderboard";
import { normaliseerRsn } from "./osrs";
import { volgendeRankup, type RankTier } from "./ranks";

export type LidRij = OpenLid & {
  id: string; discord_id: string | null; status: string; manual_override: boolean;
};

export type Podium = { soort: string; titel: string; positie: number; datum: string };
export type OverzichtLid = {
  naam: string; rank: string | null; achievement_rank: string | null;
  lid_sinds: string | null; lid_sinds_geschat: boolean;
  volgende_rankup: { rank: string; datum: string } | null;
  gewonnen: number; podiums: number; uitslagen: Podium[];
};
export type LedenOverzicht = {
  bijgewerkt_op: string;
  leden: OverzichtLid[];
};
/** Wat in de cache mag: per lid de openbare vorm plus de Discord-ID om "ik" te vinden (gaat niet naar buiten). */
export type Overzicht = { bijgewerktOp: string; leden: { discordId: string | null; lid: OverzichtLid }[] };

export function bouwOverzicht(
  bron: { leden: LidRij[]; tiers: RankTier[]; winnaars: Winnaar[]; oudeNamen: { member_id: string; oude_rsn: string }[] },
  nu: Date = new Date(), vandaag?: string,
): Overzicht {
  // Uitslagen staan op RSN, ook op een vorige naam. Teamuitslagen (bingo) horen niet bij één lid.
  const perNaam = new Map<string, Winnaar[]>();
  for (const w of bron.winnaars) {
    if (w.event_type === "BINGO" || w.positie > 3) continue;
    const sleutel = normaliseerRsn(w.rsn);
    perNaam.set(sleutel, [...(perNaam.get(sleutel) ?? []), w]);
  }
  // Een huidige naam gaat vóór een oude: die kan intussen van iemand anders zijn.
  const huidig = new Set(bron.leden.flatMap((l) => (l.member_accounts ?? []).map((a) => normaliseerRsn(a.rsn))));
  const leden = bron.leden.flatMap((l) => {
    const naam = hoofdRsn(l);
    if (!naam) return [];
    const namen = new Set([
      ...(l.member_accounts ?? []).map((a) => normaliseerRsn(a.rsn)),
      ...bron.oudeNamen.filter((o) => o.member_id === l.id).map((o) => normaliseerRsn(o.oude_rsn)).filter((n) => !huidig.has(n)),
    ]);
    const uitslagen = [...namen].flatMap((n) => perNaam.get(n) ?? [])
      .sort((a, b) => Date.parse(b.geeindigd_op) - Date.parse(a.geeindigd_op))
      .map((w) => ({ soort: w.event_type, titel: w.event_titel, positie: w.positie, datum: w.geeindigd_op }));
    const lid: OverzichtLid = {
      naam, rank: l.current_rank,
      achievement_rank: l.current_rank && ACHIEVEMENT_RANKS.includes(l.current_rank) ? l.current_rank : null,
      lid_sinds: l.joined_clan_at, lid_sinds_geschat: l.source === "wom" && !!l.joined_clan_at,
      volgende_rankup: volgendeRankup(l, bron.tiers, vandaag),
      gewonnen: uitslagen.filter((u) => u.positie === 1).length, podiums: uitslagen.length, uitslagen,
    };
    return [{ discordId: l.discord_id, lid }];
  }).sort((a, b) => a.lid.naam.localeCompare(b.lid.naam, "nl", { sensitivity: "base" }));
  return { bijgewerktOp: nu.toISOString(), leden };
}

/** Het antwoord voor één ingelogd lid: `ik` is zijn hoofd-RSN, of null als er geen koppeling is. */
export function voorLid(overzicht: Overzicht, discordId: string): LedenOverzicht & { ik: string | null } {
  return {
    bijgewerkt_op: overzicht.bijgewerktOp,
    ik: overzicht.leden.find((l) => l.discordId === discordId)?.lid.naam ?? null,
    leden: overzicht.leden.map((l) => l.lid),
  };
}
