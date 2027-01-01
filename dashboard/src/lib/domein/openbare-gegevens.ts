// Wat iedereen mag zien (vriendenvv.nl). Alleen velden die hier worden opgebouwd gaan naar buiten: nooit rijen
// doorgeven, want events bevatten ook het wachtwoord van een drop-event en Discord-ID's.
import { eisOmschrijving, ranglijst, tegelStanden, type BingoTeam, type BingoVakje, type Inzending } from "./bingo";
import { gp } from "./clanpot";
import { dropStandUit } from "./drop";
import { doelVan, eenheid, liveStandUit, prijzenUit, SOORT_LABELS, statusNu } from "./events";
import { hallOfFame, petJagers, type HofRegel, type PetJager, type Winnaar, type WielWinst } from "./leaderboard";
import { metricLabel, normaliseerRsn } from "./osrs";
import { vandaagLokaal } from "./tijd";

export type OpenEvent = {
  id: string; type: string; title: string; metric: string; status: string; starts_at: string; ends_at: string;
  prijzen: unknown; live_stand: unknown; doel?: number | null; doel_winnaars?: number | null;
};
/** Zoals uit de database, met alleen deze kolommen. `source` 'wom' = join-datum geschat. */
export type OpenLid = {
  id?: string;
  joined_clan_at: string | null; source: string; current_rank: string | null; member_accounts: { rsn: string; is_primary: boolean }[] | null;
};
/** Een 99 of max die de bot in Discord heeft gefeliciteerd. */
export type OpenMijlpaal = { kind: string; member_id: string | null; skill: string | null; created_at: string };
export type Maand = {
  maand: string;
  mijlpalen: { naam: string; wat: string; datum: string }[];
  winnaars: { soort: string; titel: string; datum: string; namen: string[] }[];
  nieuwe_leden: string[];
};
export type PubliekLid = { naam: string; lid_sinds: string | null; lid_sinds_geschat: boolean };
/** Ranks die je verdient met een prestatie in plaats van met diensttijd. */
export const ACHIEVEMENT_RANKS = ["Berserker", "Gnome child", "Gamer", "Legend", "Bob"];
/** De twee die de Hall of Fame toont (wens van Patrick, 28-12). */
const EREPLEKKEN = [
  { rank: "Berserker", titel: "PvM-winnaar" },
  { rank: "Gnome child", titel: "Skilling-winnaar" },
];
export type Ereplek = { rank: string; titel: string; leden: string[] };
export type OpenBingo = {
  id: string; titel: string; grootte: number; gestart_op: string | null; eind_op: string | null; prijzen: string[] | null;
};
/** De kaart van de lopende bingo. Zonder namen van inzenders: dat zijn Discord-namen. */
export type OpenKaart = {
  vakjes: Pick<BingoVakje, "id" | "positie" | "naam" | "aliassen" | "eis">[];
  teams: Pick<BingoTeam, "id" | "naam">[];
  inzendingen: Pick<Inzending, "team_id" | "vakje_id" | "status" | "item" | "aantal" | "created_at">[];
};
export type PubliekeBingo = {
  titel: string; grootte: number; start: string | null; eind: string | null;
  tegels: { positie: number; naam: string; eis: string | null }[];
  teams: {
    naam: string; vakjes: number; totaal: number; lijnen: number; vol: boolean;
    tegels: { positie: number; gehaald: number; nodig: number; af: boolean }[];
  }[];
};

/** `score` is null als er niets te tellen valt (eigen event waarvan staff de winnaar koos). */
type Score = { positie: number; naam: string; score: number | null };
export type PubliekEvent = {
  soort: string; titel: string; onderdeel: string; status: "loopt" | "uitslag volgt" | "gepland";
  start: string | null; eind: string | null; prijzen: string[]; eenheid: string; stand: Score[];
  /** Bij een doel krijgt iedereen die het haalt de eerste prijs (hooguit `doel_winnaars`, null = iedereen). */
  doel: number | null; doel_winnaars: number | null;
};
export type PubliekeUitslag = {
  soort: string; titel: string; geeindigd_op: string; eenheid: string;
  winnaars: (Score & { prijs: string | null })[];
};
export type OpenbareGegevens = {
  bijgewerkt_op: string;
  events: PubliekEvent[];
  uitslagen: PubliekeUitslag[];
  leaderboard: HofRegel[];
  /** Pets gepakt van het wiel; los van de BOTW/SOTW-telling. */
  wheel_of_pets: PetJager[];
  achievement_ranks: Ereplek[];
  leden: PubliekLid[];
  deze_maand: Maand;
  vorige_maand: Maand;
  bingo: PubliekeBingo | null;
  clanpot: { waarde: number; tekst: string };
};

const soortNaam = (type: string) => (type === "BINGO" ? "Bingo" : SOORT_LABELS[type] ?? type);
const STATUS = { actief: "loopt", uitslag: "uitslag volgt", gepland: "gepland" } as const;

function standVan(e: OpenEvent): Score[] {
  if (e.type === "DROP") return dropStandUit(e.live_stand).slice(0, 10).map((r) => ({ positie: r.positie, naam: r.rsn, score: r.items }));
  return (liveStandUit(e.live_stand)?.regels ?? []).map((r) => ({ positie: r.positie, naam: r.rsn, score: r.gained }));
}

function lopendEnGepland(events: OpenEvent[], bingos: OpenBingo[], nu: Date): PubliekEvent[] {
  const uit: PubliekEvent[] = events.flatMap((e) => {
    const status = STATUS[statusNu(e, nu) as keyof typeof STATUS];
    if (!status) return [];
    return [{
      soort: soortNaam(e.type), titel: e.title, onderdeel: doelVan(e), status, start: e.starts_at, eind: e.ends_at,
      prijzen: prijzenUit(e.prijzen), eenheid: e.type === "LOS" && !e.metric ? "" : eenheid(e.type, e.metric),
      stand: status === "gepland" ? [] : standVan(e), doel: e.doel || null, doel_winnaars: e.doel_winnaars || null,
    }];
  });
  for (const b of bingos) {
    uit.push({
      soort: "Bingo", titel: b.titel, onderdeel: "Bingo",
      // De bot sluit een bingo zelf af; staat die stil, dan loopt hij na het einde niet meer.
      status: b.eind_op && new Date(b.eind_op) <= nu ? "uitslag volgt" : "loopt", start: b.gestart_op, eind: b.eind_op,
      prijzen: prijzenUit(b.prijzen), eenheid: "vakjes", stand: [], doel: null, doel_winnaars: null,
    });
  }
  return uit.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
}

/** De hoofd-RSN; nooit een alt als terugval. */
export const hoofdRsn = (l: Pick<OpenLid, "member_accounts">) => l.member_accounts?.find((a) => a.is_primary)?.rsn ?? null;

function ereplekken(leden: OpenLid[]): Ereplek[] {
  return EREPLEKKEN.map((e) => ({
    ...e,
    leden: leden.filter((l) => l.current_rank === e.rank).flatMap((l) => hoofdRsn(l) ?? [])
      .sort((a, b) => a.localeCompare(b, "nl", { sensitivity: "base" })),
  }));
}

/** De ledenlijst op naam: alleen de hoofd-RSN en sinds wanneer. */
function ledenlijst(leden: OpenLid[]): PubliekLid[] {
  return leden.flatMap((l) => {
    const naam = hoofdRsn(l);
    if (!naam) return [];
    return [{ naam, lid_sinds: l.joined_clan_at, lid_sinds_geschat: l.source === "wom" && !!l.joined_clan_at }];
  }).sort((a, b) => a.naam.localeCompare(b.naam, "nl", { sensitivity: "base" }));
}

/** De live kaart: per team de stand van elke tegel, beste team eerst. */
function bingoKaart(b: OpenBingo, kaart: OpenKaart): PubliekeBingo {
  const vakjes = [...kaart.vakjes].sort((a, c) => a.positie - c.positie) as BingoVakje[];
  const inzendingen = kaart.inzendingen.map((i) => ({ ...i, naam: null })) as Inzending[];
  return {
    titel: b.titel, grootte: b.grootte, start: b.gestart_op, eind: b.eind_op,
    tegels: vakjes.map((v) => ({ positie: v.positie, naam: v.naam, eis: eisOmschrijving(v) })),
    teams: ranglijst(b.grootte, kaart.teams as BingoTeam[], vakjes, inzendingen).map(({ team, voortgang }) => {
      const standen = tegelStanden(vakjes, inzendingen, team.id);
      return {
        naam: team.naam, ...voortgang,
        tegels: vakjes.map((v) => {
          const s = standen.get(v.id)!;
          return { positie: v.positie, gehaald: s.gehaald, nodig: s.nodig, af: s.af };
        }),
      };
    }),
  };
}

/** De laatste vijftig uitslagen (ook de oude events), nieuwste eerst, met hooguit honderd namen per event (een bingoteam telt er tientallen). */
function uitslagen(winnaars: Winnaar[], aantal = 50): PubliekeUitslag[] {
  const per = new Map<string, Winnaar[]>();
  for (const w of winnaars) {
    const sleutel = w.event_id ?? `${w.event_titel}|${w.geeindigd_op}`;
    per.set(sleutel, [...(per.get(sleutel) ?? []), w]);
  }
  return [...per.values()]
    .sort((a, b) => Date.parse(b[0].geeindigd_op) - Date.parse(a[0].geeindigd_op))
    .slice(0, aantal)
    .map((rijen) => {
      const zonderScore = rijen[0].event_type === "LOS" && !rijen[0].metric;
      return {
        soort: soortNaam(rijen[0].event_type), titel: rijen[0].event_titel, geeindigd_op: rijen[0].geeindigd_op,
        eenheid: zonderScore ? "" : eenheid(rijen[0].event_type, rijen[0].metric),
        winnaars: [...rijen].sort((a, b) => a.positie - b.positie).slice(0, 100)
          .map((w) => ({ positie: w.positie, naam: w.rsn, score: zonderScore ? null : w.gained, prijs: w.prijs || null })),
      };
    });
}

/** Wat er in één kalendermaand (Nederlandse tijd) gebeurde. Alleen wat ook elders op de website al openbaar is. */
function maandOverzicht(maand: string, mijlpalen: OpenMijlpaal[], alleUitslagen: PubliekeUitslag[], leden: OpenLid[]): Maand {
  const in_ = (moment: string) => vandaagLokaal(new Date(moment)).startsWith(maand);
  const naamVan = new Map(leden.flatMap((l) => { const n = hoofdRsn(l); return l.id && n ? [[l.id, n] as const] : []; }));
  return {
    maand,
    // Op lid en niet op de naam van toen: wie de clan heeft verlaten, staat er niet meer bij.
    mijlpalen: mijlpalen.filter((m) => in_(m.created_at)).flatMap((m) => {
      const naam = naamVan.get(m.member_id ?? "");
      return naam ? [{ naam, wat: m.kind === "max" ? "Max" : `99 ${metricLabel(m.skill ?? "")}`, datum: m.created_at }] : [];
    }).sort((a, b) => Date.parse(b.datum) - Date.parse(a.datum)),
    winnaars: alleUitslagen.filter((u) => in_(u.geeindigd_op)).map((u) => ({
      soort: u.soort, titel: u.titel, datum: u.geeindigd_op,
      namen: u.winnaars.filter((w) => w.positie === 1).map((w) => w.naam),
    })),
    nieuwe_leden: ledenlijst(leden.filter((l) => l.joined_clan_at?.startsWith(maand))).map((l) => l.naam),
  };
}

export function openbareGegevens(
  bron: { events: OpenEvent[]; bingos: OpenBingo[]; winnaars: Winnaar[]; wiel?: WielWinst[]; clanpot: number; rsns: string[]; leden: OpenLid[]; mijlpalen?: OpenMijlpaal[]; kaart?: OpenKaart | null; testmodus?: boolean; leaderboardVanaf?: string | null },
  nu: Date = new Date(),
): OpenbareGegevens {
  // Bij een drop-event zonder gekoppelde en leesbare RSN bewaart de bot de Discord-naam van de inzender.
  // Daarom gaat daar alleen een naam naar buiten die als RSN bij de clan bekend is.
  const bekend = new Set(bron.rsns.map(normaliseerRsn));
  const veilig = (naam: string) => (bekend.has(normaliseerRsn(naam)) ? naam : "Onbekend");
  const events = bron.events.map((e) => (e.type !== "DROP" ? e : {
    ...e, live_stand: { regels: dropStandUit(e.live_stand).map((r) => ({ ...r, rsn: veilig(r.rsn) })) },
  }));
  const winnaars = bron.winnaars.map((w) => (w.event_type === "DROP" ? { ...w, rsn: veilig(w.rsn) } : w));
  // In testmodus is wat er loopt of klaarstaat een proef: dat hoort niet op de website.
  const proef = !!bron.testmodus;
  const lijst = uitslagen(winnaars);
  const maand = vandaagLokaal(nu).slice(0, 7);
  const [j, m] = maand.split("-").map(Number);
  const vorige = m === 1 ? `${j - 1}-12` : `${j}-${String(m - 1).padStart(2, "0")}`;
  const overMaand = (welke: string) => maandOverzicht(welke, bron.mijlpalen ?? [], lijst, bron.leden);
  return {
    bijgewerkt_op: nu.toISOString(),
    events: proef ? [] : lopendEnGepland(events, bron.bingos, nu),
    uitslagen: lijst,
    // Na "Leaderboard resetten" telt alles van daarvoor niet meer mee, net als in Discord en het dashboard.
    leaderboard: hallOfFame(bron.leaderboardVanaf
      ? winnaars.filter((w) => Date.parse(w.geeindigd_op) >= Date.parse(bron.leaderboardVanaf!)) : winnaars, 10),
    // Nooit een Discord-naam naar buiten: alleen een RSN die bij de clan bekend is.
    wheel_of_pets: petJagers(bron.wiel ?? [], (w) => w.hoofd_rsn ?? (w.rsn ? veilig(w.rsn) : "Onbekend")).slice(0, 20),
    achievement_ranks: ereplekken(bron.leden),
    leden: ledenlijst(bron.leden),
    deze_maand: overMaand(maand),
    vorige_maand: overMaand(vorige),
    bingo: !proef && bron.bingos[0] && bron.kaart ? bingoKaart(bron.bingos[0], bron.kaart) : null,
    clanpot: { waarde: bron.clanpot, tekst: gp(bron.clanpot) },
  };
}
