import { dagenTussen, plusDagen, vandaagLokaal } from "./tijd";

/** `afgevinkt_door` als de bot zag dat de rank in-game gegeven is (WOM_AFGEVINKT_DOOR in sync_service.py). */
export const WOM_DOOR = "WOM";

export type RankTier = {
  name: string;
  sort_order: number;
  min_days: number | null;
  is_auto: boolean;
  is_endpoint: boolean;
  discord_role_id: string | null;
};

export type LidVoorRank = {
  status: string;
  current_rank: string | null;
  joined_clan_at: string | null;
  manual_override: boolean;
};

/** Zelfde als volgende_rankup in de bot: volgende automatische rank en de datum waarop die verdiend is. */
export function volgendeRankup(lid: LidVoorRank, tiers: RankTier[], vandaag: string = vandaagLokaal()): { rank: string; datum: string } | null {
  if (lid.status === "verlaten" || lid.manual_override || !lid.joined_clan_at) return null;
  const huidig = tiers.find((t) => t.name === lid.current_rank);
  if (!huidig || !huidig.is_auto || huidig.is_endpoint) return null;
  const volgende = tiers
    .filter((t) => t.is_auto && t.sort_order > huidig.sort_order && t.min_days !== null)
    .sort((a, b) => a.sort_order - b.sort_order)[0];
  if (!volgende) return null;
  const joined = lid.joined_clan_at.slice(0, 10);
  // Al genoeg dagen voor een nog hogere rank? De bot geeft meteen de hoogste verdiende.
  const dagen = dagenTussen(joined, vandaag);
  const doel = tiers
    .filter((t) => t.is_auto && t.sort_order > volgende.sort_order && t.min_days !== null && t.min_days <= dagen)
    .sort((a, b) => b.sort_order - a.sort_order)[0] ?? volgende;
  return { rank: doel.name, datum: plusDagen(joined, doel.min_days!) };
}

/**
 * Wat er na een verlaging met de "al gemeld"-regels boven de nieuwe rank moet. De bot meldt elke rank-up
 * maar één keer. Ranks waar het lid de dagen nog niet voor heeft: wissen, anders krijgt het die nooit meer.
 * Ranks waar de dagen al wel genoeg voor zijn: bezet houden, anders zet de bot de verlaging meteen terug.
 */
export function naVerlaging(lidId: string, tiers: RankTier[], nieuw: string, dagen: number | null) {
  const doel = tiers.find((t) => t.name === nieuw);
  const hoger = doel ? tiers.filter((t) => t.sort_order > doel.sort_order) : [];
  const verdiend = (t: RankTier) => t.is_auto && t.min_days !== null && dagen !== null && t.min_days <= dagen;
  const sleutel = (t: RankTier) => `rank_up:${lidId}:${t.name}`;
  return { wissen: hoger.filter((t) => !verdiend(t)).map(sleutel), bezet: hoger.filter(verdiend).map(sleutel) };
}

export type TeHogeRank = {
  /** Rank die bij de diensttijd past; null als zelfs de laagste rank nog niet verdiend is. */
  hoort: string | null;
  /** Dag waarop de huidige rank wel verdiend is, en hoeveel dagen dat nog duurt. */
  datum: string;
  tekort: number;
  /** Dagen in de clan en wat de rank vraagt. */
  dagen: number;
  nodig: number;
};

/**
 * Heeft dit lid een rank waarvoor de dagen nog niet gehaald zijn? Alleen ranks met een dagengrens tellen
 * (ook Templar). Speciale ranks, een vaste rank en een onbekende join-datum geven null.
 */
export function teHogeRank(lid: LidVoorRank, tiers: RankTier[], vandaag: string): TeHogeRank | null {
  if (lid.status === "verlaten" || lid.manual_override || !lid.joined_clan_at) return null;
  const huidig = tiers.find((t) => t.name === lid.current_rank);
  if (!huidig || !huidig.is_auto || huidig.min_days === null) return null;
  const joined = lid.joined_clan_at.slice(0, 10);
  const datum = plusDagen(joined, huidig.min_days);
  const tekort = dagenTussen(vandaag, datum);
  if (tekort <= 0) return null;
  const dagen = dagenTussen(joined, vandaag);
  const hoort = tiers
    // Alleen lagere ranks: ook als de dagen in de ladder niet oplopen, is "verlagen" nooit een promotie.
    .filter((t) => t.is_auto && t.sort_order < huidig.sort_order && t.min_days !== null && t.min_days <= dagen)
    .sort((a, b) => b.sort_order - a.sort_order)[0];
  return { hoort: hoort?.name ?? null, datum, tekort, dagen, nodig: huidig.min_days };
}

export type LadderWijziging = { naam: string; min_days?: number; discord_role_id: string | null };
export type LadderFout = { veld: string; bericht: string };

/** Veldnamen in het ladderformulier; één formulier voor alle ranks. */
export const ladderVeld = {
  dagen: (naam: string) => `dagen:${naam}`,
  rol: (naam: string) => `rol:${naam}`,
};

/**
 * Leest het ladderformulier en geeft alleen de ranks terug die echt veranderen.
 * `lees(veld)` geeft de ruwe invoer (of null als het veld er niet is). Gooit niet: een fout
 * komt terug met het veld erbij, zodat het formulier daar de focus kan zetten.
 */
/** `lees` geeft null voor een veld dat staff niet wijzigde: dan geldt wat er nu staat. */
export function leesLadder(
  tiers: RankTier[], lees: (veld: string) => string | null, parseRol: (tekst: string) => string | null,
): { wijzigingen: LadderWijziging[] } | { fout: LadderFout } {
  const wijzigingen: LadderWijziging[] = [];
  for (const t of tiers) {
    const rolVeld = ladderVeld.rol(t.name);
    let rol: string | null;
    try {
      rol = parseRol(lees(rolVeld) ?? t.discord_role_id ?? "");
    } catch (e) {
      return { fout: { veld: rolVeld, bericht: `${t.name}: ${e instanceof Error ? e.message : String(e)}` } };
    }
    const w: LadderWijziging = { naam: t.name, discord_role_id: rol };
    let anders = rol !== (t.discord_role_id ?? null);
    // Dagen alleen voor automatische ranks; eind- en speciale ranks hebben geen tijdsgrens.
    if (t.is_auto) {
      const dagVeld = ladderVeld.dagen(t.name);
      const ruw = (lees(dagVeld) ?? String(t.min_days ?? "")).trim();
      const dagen = Number(ruw);
      if (!ruw || !Number.isInteger(dagen) || dagen < 0 || dagen > 10000) {
        return { fout: { veld: dagVeld, bericht: `${t.name}: dagen moet een heel getal tussen 0 en 10000 zijn.` } };
      }
      w.min_days = dagen;
      anders ||= dagen !== t.min_days;
    }
    if (anders) wijzigingen.push(w);
  }
  // Een hogere rank mag niet eerder komen dan een lagere, anders kloppen rank-ups en "te hoog" niet meer.
  let vorige: { naam: string; dagen: number } | null = null;
  for (const t of [...tiers].filter((t) => t.is_auto).sort((a, b) => a.sort_order - b.sort_order)) {
    const nieuw = wijzigingen.find((w) => w.naam === t.name);
    const dagen = nieuw?.min_days ?? t.min_days;
    if (dagen === null) continue;
    if (vorige && dagen < vorige.dagen) {
      // Wijs naar het veld dat is aangepast: deze rank, of anders de lagere erboven in de lijst.
      const veld = ladderVeld.dagen(nieuw && nieuw.min_days !== t.min_days ? t.name : vorige.naam);
      return { fout: { veld, bericht: `${t.name} (${dagen} dagen) kan niet minder dagen vragen dan ${vorige.naam} (${vorige.dagen}).` } };
    }
    vorige = { naam: t.name, dagen };
  }
  return { wijzigingen };
}
