// Wat iedereen mag zien (vriendenvv.nl). Alleen velden die hier worden opgebouwd gaan naar buiten: nooit rijen
// doorgeven, want events bevatten ook het wachtwoord van een drop-event en Discord-ID's.
import { gp } from "./clanpot";
import { dropStandUit } from "./drop";
import { doelVan, eenheid, liveStandUit, prijzenUit, SOORT_LABELS, statusNu } from "./events";
import { hallOfFame, type HofRegel, type Winnaar } from "./leaderboard";
import { normaliseerRsn } from "./osrs";

export type OpenEvent = {
  id: string; type: string; title: string; metric: string; status: string; starts_at: string; ends_at: string;
  prijzen: unknown; live_stand: unknown;
};
/** Zoals uit de database, met alleen deze kolommen. `source` 'wom' = join-datum geschat. */
export type OpenLid = {
  joined_clan_at: string | null; source: string; member_accounts: { rsn: string; is_primary: boolean }[] | null;
};
export type PubliekLid = { naam: string; lid_sinds: string | null; lid_sinds_geschat: boolean };
export type OpenBingo = { titel: string; gestart_op: string | null; eind_op: string | null; prijzen: string[] | null };

/** `score` is null als er niets te tellen valt (eigen event waarvan staff de winnaar koos). */
type Score = { positie: number; naam: string; score: number | null };
export type PubliekEvent = {
  soort: string; titel: string; onderdeel: string; status: "loopt" | "uitslag volgt" | "gepland";
  start: string | null; eind: string | null; prijzen: string[]; eenheid: string; stand: Score[];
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
  leden: PubliekLid[];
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
      prijzen: prijzenUit(e.prijzen), eenheid: e.type === "LOS" && !e.metric ? "" : eenheid(e.type, e.metric), stand: status === "gepland" ? [] : standVan(e),
    }];
  });
  for (const b of bingos) {
    uit.push({
      soort: "Bingo", titel: b.titel, onderdeel: "Bingo", status: "loopt", start: b.gestart_op, eind: b.eind_op,
      prijzen: prijzenUit(b.prijzen), eenheid: "vakjes", stand: [],
    });
  }
  return uit.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
}

/** De ledenlijst op naam: alleen de hoofd-RSN en sinds wanneer. */
function ledenlijst(leden: OpenLid[]): PubliekLid[] {
  return leden.flatMap((l) => {
    const account = l.member_accounts?.find((a) => a.is_primary) ?? l.member_accounts?.[0];
    if (!account) return [];
    return [{ naam: account.rsn, lid_sinds: l.joined_clan_at, lid_sinds_geschat: l.source === "wom" && !!l.joined_clan_at }];
  }).sort((a, b) => a.naam.localeCompare(b.naam, "nl", { sensitivity: "base" }));
}

/** De laatste uitslagen, nieuwste eerst, met hooguit tien namen per event. */
function uitslagen(winnaars: Winnaar[], aantal = 10): PubliekeUitslag[] {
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
        winnaars: [...rijen].sort((a, b) => a.positie - b.positie).slice(0, 10)
          .map((w) => ({ positie: w.positie, naam: w.rsn, score: zonderScore ? null : w.gained, prijs: w.prijs || null })),
      };
    });
}

export function openbareGegevens(
  bron: { events: OpenEvent[]; bingos: OpenBingo[]; winnaars: Winnaar[]; clanpot: number; rsns: string[]; leden: OpenLid[] },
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
  return {
    bijgewerkt_op: nu.toISOString(),
    events: lopendEnGepland(events, bron.bingos, nu),
    uitslagen: uitslagen(winnaars),
    leaderboard: hallOfFame(winnaars, 10),
    leden: ledenlijst(bron.leden),
    clanpot: { waarde: bron.clanpot, tekst: gp(bron.clanpot) },
  };
}
