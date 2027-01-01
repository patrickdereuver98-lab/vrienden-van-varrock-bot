// Ledengegevens voor de ledenomgeving van vriendenvv.nl: alleen voor ingelogde clanleden. Net als bij de
// openbare gegevens wordt elk veld hier zelf opgebouwd: nooit Discord-ID's, notities of rijen doorgeven.
import { ACHIEVEMENT_RANKS, hoofdRsn, type OpenLid } from "./openbare-gegevens";
import { naamEigenaar, type Meegedaan, type OudeNaam } from "./deelname";
import type { Winnaar } from "./leaderboard";
import { normaliseerRsn } from "./osrs";
import { volgendeRankup, type RankTier } from "./ranks";
import { dagenTussen, vandaagLokaal } from "./tijd";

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
/** Alleen voor het lid zelf: hoe ver ben ik, en waar deed ik aan mee? */
export type MijnVoortgang = {
  rank: string | null; dagen: number | null;
  volgende_rankup: { rank: string; datum: string; dagen_te_gaan: number } | null;
  meegedaan: Meegedaan[];
};
/** Wat in de cache mag: per lid de openbare vorm plus de Discord-ID om "ik" te vinden (gaat niet naar buiten). */
export type Overzicht = { bijgewerktOp: string; leden: { discordId: string | null; lid: OverzichtLid; mijn: MijnVoortgang }[] };

/** Hoort een uitslag op deze (genormaliseerde) naam bij het lid met deze namen? Een oude naam telt tot de dag van de wissel. */
export function wasToenVan(
  naam: string, einde: string, huidig: string[], oud: { oude_rsn: string; gewijzigd_op: string }[],
): boolean {
  return huidig.includes(naam)
    || oud.some((o) => normaliseerRsn(o.oude_rsn) === naam && Date.parse(o.gewijzigd_op) >= Date.parse(einde));
}

export function bouwOverzicht(
  bron: { leden: LidRij[]; tiers: RankTier[]; winnaars: Winnaar[]; oudeNamen: OudeNaam[]; deelname?: ReadonlyMap<string, Meegedaan[]> },
  nu: Date = new Date(), vandaag: string = vandaagLokaal(nu),
): Overzicht {
  // Vertrokken leden tellen mee in het zoeken, maar komen niet in de uitvoer.
  const eigenaar = naamEigenaar(bron.leden, bron.oudeNamen);
  const perLid = new Map<string, Winnaar[]>();
  for (const w of bron.winnaars) {
    // Teamuitslagen (bingo) horen niet bij één lid.
    if (w.event_type === "BINGO" || w.positie > 3) continue;
    const id = eigenaar(w.rsn, w.geeindigd_op);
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
    const volgende = lid.volgende_rankup;
    const mijn: MijnVoortgang = {
      rank: l.current_rank, dagen: l.joined_clan_at ? Math.max(0, dagenTussen(l.joined_clan_at, vandaag)) : null,
      volgende_rankup: volgende && { ...volgende, dagen_te_gaan: Math.max(0, dagenTussen(vandaag, volgende.datum)) },
      meegedaan: bron.deelname?.get(l.id) ?? [],
    };
    return [{ discordId: l.discord_id, lid, mijn }];
  }).sort((a, b) => a.lid.naam.localeCompare(b.lid.naam, "nl", { sensitivity: "base" }));
  return { bijgewerktOp: nu.toISOString(), leden };
}

/** Het antwoord voor één ingelogd lid: `ik` en `mijn` gaan over dat lid zelf, of zijn null als er geen koppeling is. */
export function voorLid(overzicht: Overzicht, discordId: string): LedenOverzicht & { ik: string | null; mijn: MijnVoortgang | null } {
  const zelf = overzicht.leden.find((l) => l.discordId === discordId);
  return {
    bijgewerkt_op: overzicht.bijgewerktOp,
    ik: zelf?.lid.naam ?? null,
    mijn: zelf?.mijn ?? null,
    leden: overzicht.leden.map((l) => l.lid),
  };
}
