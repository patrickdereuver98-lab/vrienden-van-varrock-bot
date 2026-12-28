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

export type OudeNaam = { member_id: string; oude_rsn: string; gewijzigd_op: string };

/** Hoort een uitslag op deze (genormaliseerde) naam bij het lid met deze namen? Een oude naam telt tot de dag van de wissel. */
export function wasToenVan(
  naam: string, einde: string, huidig: string[], oud: { oude_rsn: string; gewijzigd_op: string }[],
): boolean {
  return huidig.includes(naam)
    || oud.some((o) => normaliseerRsn(o.oude_rsn) === naam && Date.parse(o.gewijzigd_op) >= Date.parse(einde));
}

export function bouwOverzicht(
  bron: { leden: LidRij[]; tiers: RankTier[]; winnaars: Winnaar[]; oudeNamen: OudeNaam[] },
  nu: Date = new Date(), vandaag?: string,
): Overzicht {
  // Uitslagen staan op de RSN van toen. Elke uitslag gaat naar precies één lid: wie die naam na het event
  // heeft ingeruild had hem toen, anders is het de huidige eigenaar. Vertrokken leden tellen mee in het
  // zoeken (anders schuift hun winst door naar een ander), maar komen niet in de uitvoer.
  const eigenaar = new Map<string, string>();
  for (const l of [...bron.leden].sort((a, b) => Number(a.status === "verlaten") - Number(b.status === "verlaten"))) {
    for (const a of l.member_accounts ?? []) {
      const sleutel = normaliseerRsn(a.rsn);
      if (!eigenaar.has(sleutel)) eigenaar.set(sleutel, l.id);
    }
  }
  const wissels = [...bron.oudeNamen].sort((a, b) => Date.parse(a.gewijzigd_op) - Date.parse(b.gewijzigd_op));
  const perLid = new Map<string, Winnaar[]>();
  for (const w of bron.winnaars) {
    // Teamuitslagen (bingo) horen niet bij één lid.
    if (w.event_type === "BINGO" || w.positie > 3) continue;
    const sleutel = normaliseerRsn(w.rsn);
    const toen = Date.parse(w.geeindigd_op);
    const id = wissels.find((o) => normaliseerRsn(o.oude_rsn) === sleutel && Date.parse(o.gewijzigd_op) >= toen)?.member_id
      ?? eigenaar.get(sleutel);
    if (id) perLid.set(id, [...(perLid.get(id) ?? []), w]);
  }
  const leden = bron.leden.flatMap((l) => {
    const naam = hoofdRsn(l);
    if (!naam || l.status === "verlaten") return [];
    const uitslagen = (perLid.get(l.id) ?? [])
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
