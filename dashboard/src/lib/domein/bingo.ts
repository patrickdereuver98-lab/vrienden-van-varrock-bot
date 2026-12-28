// PvM-bingo (gelijk aan src/services/bingo_engine.py in de bot): puur rekenwerk, getest.

import { normaliseerRsn } from "./osrs";
import { lokaalNaarUtc } from "./tijd";

export const MIN_GROOTTE = 3;
export const MAX_GROOTTE = 7;

export type BingoStatus = "concept" | "actief" | "afgelopen";
export type InzendingStatus = "nieuw" | "goedgekeurd" | "twijfel" | "afgekeurd";

export type Bingo = {
  id: string; titel: string; grootte: number; status: BingoStatus; automatisch: boolean; drempel: number;
  door: string | null; created_at: string; achtergrond: string | null; achtergrond_kop: boolean;
  voorstel: string | null;
  /** Het startbericht dat staff zelf schreef of liet schrijven. */
  aankondiging?: string | null;
  /** Maakt de bot bij de start eigen Discord-kanalen per team? */
  team_kanalen: boolean;
  /** Geplande start (alleen informatie) en einde (de bot stopt de bingo dan zelf). */
  start_op?: string | null; eind_op?: string | null;
  /** Prijs per plek (1e, 2e, …) en de teams die hun prijs al kregen. */
  prijzen?: string[] | null; prijzen_uitgekeerd?: string[] | null;
  gestart_op?: string | null; geeindigd_op?: string | null; uitslag?: UitslagRij[] | null;
};
/** Bevroren eindstand die de bot vastlegt als een bingo afloopt (`bingos.uitslag`). */
export type UitslagRij = {
  plek: number; team: string; vakjes: number; totaal: number; lijnen: number; vol: boolean;
  drops: number; topper: string | null;
};
export type Item = { naam: string; aliassen: string[] };
/** sets → onderdelen → alternatieven. Eén set moet af; elk onderdeel van die set `aantal` keer. */
export type Eis = { aantal: number; sets: Item[][][] };
export type BingoVakje = {
  id: string; bingo_id: string; positie: number; naam: string; aliassen: string[]; eis: Eis | null;
};
export type BingoTeam = {
  id: string; bingo_id: string; naam: string; rol_id: string | null; leden: string[];
  /** Discord-ID's van de teamkanalen (gelijk aan bingo_kanalen.py in de bot); leeg = nog geen kanalen. */
  kanalen: Partial<Record<TeamKanaal | "categorie" | "info_bericht" | "naam", string>>;
};
export type TeamKanaal = "info" | "inleveren" | "chat" | "spraak";
export type AiLezing = {
  vakje: number | null; item: string; zekerheid: number; uitleg: string; geen_drop: boolean; aantal?: number;
};
export type Inzending = {
  id: string; bingo_id: string; team_id: string | null; vakje_id: string | null; status: InzendingStatus;
  bron: "discord" | "handmatig"; naam: string | null; bestand: string | null; channel_id: string | null;
  message_id: string | null; ai: AiLezing | null; reden: string | null; beoordeeld_door: string | null;
  item: string | null; aantal: number; created_at: string;
};

export type VakjeInvoer = { naam: string; aliassen: string[]; eis: Eis };

/** 'Tanzanite Fang!' → 'tanzanite fang' (gelijk aan normaliseer() in de bot). */
export function normaliseer(tekst: string): string {
  return (tekst ?? "").toLowerCase().replace(/'/g, "").replace(/[^0-9a-z]+/g, " ").trim().split(/\s+/).filter(Boolean).join(" ");
}

const vereist = (v: Pick<BingoVakje, "naam" | "aliassen" | "eis">): Eis =>
  v.eis ?? { aantal: 1, sets: [[[{ naam: v.naam, aliassen: v.aliassen }]]] };

/** Alle items van een tegel, zonder dubbele. */
export function itemsVan(v: Pick<BingoVakje, "naam" | "aliassen" | "eis">): Item[] {
  const uit = new Map<string, Item>();
  for (const s of vereist(v).sets) for (const o of s) for (const i of o) if (!uit.has(normaliseer(i.naam))) uit.set(normaliseer(i.naam), i);
  return [...uit.values()];
}

const eenvoudig = (e: Eis) => e.aantal === 1 && e.sets.length === 1 && e.sets[0].length === 1 && e.sets[0][0].length === 1;

export function eisTekst(e: Eis, metAliassen = false): string {
  const item = (i: Item) => (metAliassen ? [i.naam, ...i.aliassen].join(" | ") : i.naam);
  const sets = e.sets.map((s) => s.map((o) => o.map(item).join(" / ")).join(" + ")).join(" ; ");
  return e.aantal > 1 ? `${e.aantal}x ${sets}` : sets;
}

/**
 * Eén regel = één tegel. Schrijfwijze:
 *   "5. 3x Black mask"                       aantal
 *   "7. Dragon axe / Dragon dagger"          een van (Or, Any, Any Piece)
 *   "2. Berserker ring + Archers ring"       allemaal nodig (+, Set)
 *   "13. Mix set: Helm A / Helm B + Body A / Body B"
 *   "19. Any set: A + B ; C + D"             een complete set naar keuze
 * Een titel staat voor de dubbele punt; andere namen van een item na een | ("Twisted bow | tbow");
 * alles na een # is commentaar. Nummers vooraan bepalen de plek; zonder nummers rij voor rij.
 */
export function parseTegel(regel: string): { nummer: number | null; tegel?: VakjeInvoer; fout?: string } {
  let rest = regel.split("#")[0].trim();
  let nummer: number | null = null;
  const nr = rest.match(/^(\d{1,2})\s*[.):-]\s*/);
  if (nr) { nummer = Number(nr[1]); rest = rest.slice(nr[0].length); }
  let titel = "";
  const dubbelepunt = rest.indexOf(":");
  if (dubbelepunt >= 0) { titel = rest.slice(0, dubbelepunt).trim(); rest = rest.slice(dubbelepunt + 1).trim(); }
  let aantal = 1;
  const voor = rest.match(/^(\d{1,4})\s*[x×]\s+/i);
  const na = rest.match(/\s+[x×]?\s*(\d{1,4})\s*[x×]?$/i);
  if (voor) { aantal = Number(voor[1]); rest = rest.slice(voor[0].length); }
  else if (na && /[x×]/i.test(na[0])) { aantal = Number(na[1]); rest = rest.slice(0, -na[0].length); }
  const sets: Item[][][] = rest.split(";").map((s) => s.split("+").map((o) => o.split("/").map((alt) => {
    const [naam, ...aliassen] = alt.split("|").map((d) => d.trim());
    return { naam: naam.slice(0, 80), aliassen: aliassen.filter(Boolean).map((a) => a.slice(0, 80)).slice(0, 10) };
  }).filter((i) => i.naam)).filter((o) => o.length)).filter((s) => s.length);
  const leeg = sets.flat(2).some((i) => !/[a-z]/i.test(i.naam));
  if (!sets.length || leeg) return { nummer, fout: "geen item ingevuld" };
  if (aantal < 1 || aantal > 1000) return { nummer, fout: "aantal moet tussen 1 en 1000 liggen" };
  const eis: Eis = { aantal, sets };
  const naam = (titel || (eenvoudig(eis) ? sets[0][0][0].naam : eisTekst(eis))).slice(0, 80);
  const aliassen = [...new Set(sets.flat(2).flatMap((i) => [i.naam, ...i.aliassen]))].slice(0, 60);
  return { nummer, tegel: { naam, aliassen, eis } };
}

export function parseVakjes(tekst: string, grootte: number): { vakjes: VakjeInvoer[]; fout?: string } {
  const regels = tekst.split(/\r?\n/).map((r) => r.trim()).filter((r) => r && !r.startsWith("#"));
  const nodig = grootte * grootte;
  const gelezen = regels.map(parseTegel);
  const metNummer = gelezen.filter((g) => g.nummer !== null).length;
  if (metNummer && metNummer !== gelezen.length) {
    return { vakjes: [], fout: "Geef alle tegels een nummer, of geen enkele." };
  }
  const slecht = gelezen.findIndex((g) => g.fout);
  if (slecht >= 0) {
    const g = gelezen[slecht];
    return { vakjes: [], fout: `${g.nummer ? `Tegel ${g.nummer}` : `Regel ${slecht + 1}`}: ${g.fout}.` };
  }
  if (gelezen.length !== nodig) {
    return { vakjes: [], fout: `Een ${grootte}×${grootte}-kaart heeft ${nodig} tegels nodig; je hebt er ${gelezen.length}.` };
  }
  if (!metNummer) return { vakjes: gelezen.map((g) => g.tegel!) };
  const vakjes: VakjeInvoer[] = new Array(nodig);
  for (const g of gelezen) {
    const n = g.nummer!;
    if (n < 1 || n > nodig) return { vakjes: [], fout: `Tegel ${n} past niet op een ${grootte}×${grootte}-kaart.` };
    if (vakjes[n - 1]) return { vakjes: [], fout: `Tegel ${n} staat er twee keer in.` };
    vakjes[n - 1] = g.tegel!;
  }
  return { vakjes };
}

export function tegelAlsTekst(v: Pick<BingoVakje, "naam" | "aliassen" | "eis" | "positie">): string {
  const eis = vereist(v);
  const tekst = eisTekst(eis, true);
  const automatisch = eenvoudig(eis) ? eis.sets[0][0][0].naam : eisTekst(eis);
  return `${v.positie + 1}. ${v.naam === automatisch || !v.eis ? "" : `${v.naam}: `}${tekst}`;
}

export function vakjesAlsTekst(vakjes: Pick<BingoVakje, "naam" | "aliassen" | "eis" | "positie">[]): string {
  return [...vakjes].sort((a, b) => a.positie - b.positie).map(tegelAlsTekst).join("\n");
}

/** Korte omschrijving onder de titel als de tegel meer vraagt dan één item. */
export function eisOmschrijving(v: Pick<BingoVakje, "naam" | "aliassen" | "eis">): string | null {
  const eis = vereist(v);
  return eenvoudig(eis) ? null : eisTekst(eis);
}

export type Bijdrage = { item: string | null; aantal: number; naam: string };
/** `inzendingen` = hoeveel goedgekeurde inzendingen er op deze tegel staan. */
export type TegelStand = { gehaald: number; nodig: number; af: boolean; door: string[]; inzendingen: number };

const past = (item: string, onderdeel: Item[]) =>
  onderdeel.some((i) => [i.naam, ...i.aliassen].map(normaliseer).includes(normaliseer(item)));

/** Gelijk aan tegel_stand() in de bot: de set die het verst is, telt. */
export function tegelStand(v: Pick<BingoVakje, "naam" | "aliassen" | "eis">, bijdragen: Bijdrage[]): TegelStand {
  const eis = vereist(v);
  const door = [...new Set(bijdragen.map((b) => b.naam).filter(Boolean))];
  const kleinste = Math.min(...eis.sets.map((s) => s.length)) * eis.aantal;
  if (bijdragen.some((b) => b.item === null)) return { gehaald: kleinste, nodig: kleinste, af: true, door, inzendingen: bijdragen.length };
  let beste = { ratio: -1, gehaald: 0, nodig: kleinste };
  for (const s of eis.sets) {
    const nodig = s.length * eis.aantal;
    const gehaald = s.reduce((som, o) => som + Math.min(eis.aantal,
      bijdragen.filter((b) => b.item && past(b.item, o)).reduce((t, b) => t + b.aantal, 0)), 0);
    const ratio = gehaald / nodig;
    if (ratio > beste.ratio || (ratio === beste.ratio && nodig < beste.nodig)) beste = { ratio, gehaald, nodig };
  }
  return { gehaald: beste.gehaald, nodig: beste.nodig, af: beste.gehaald >= beste.nodig, door, inzendingen: bijdragen.length };
}

/** vakje_id → stand, voor één team. Een goedgekeurde inzending zonder item maakt de hele tegel af. */
export function tegelStanden(vakjes: BingoVakje[], inzendingen: Inzending[], teamId: string): Map<string, TegelStand> {
  const per = new Map<string, Bijdrage[]>();
  for (const i of [...inzendingen].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (i.team_id !== teamId || i.status !== "goedgekeurd" || !i.vakje_id) continue;
    per.set(i.vakje_id, [...(per.get(i.vakje_id) ?? []), { item: i.item ?? null, aantal: Math.max(1, i.aantal ?? 1), naam: i.naam ?? "" }]);
  }
  return new Map(vakjes.map((v) => [v.id, tegelStand(v, per.get(v.id) ?? [])]));
}

export function lijnen(grootte: number): number[][] {
  const r = Array.from({ length: grootte }, (_, i) => i);
  return [
    ...r.map((rij) => r.map((k) => rij * grootte + k)),
    ...r.map((k) => r.map((rij) => rij * grootte + k)),
    r.map((i) => i * grootte + i),
    r.map((i) => i * grootte + (grootte - 1 - i)),
  ];
}

export type Voortgang = { vakjes: number; totaal: number; lijnen: number; vol: boolean };

export function voortgang(grootte: number, af: Set<number>): Voortgang {
  const totaal = grootte * grootte;
  const geldig = new Set([...af].filter((p) => p >= 0 && p < totaal));
  const volle = lijnen(grootte).filter((l) => l.every((p) => geldig.has(p))).length;
  return { vakjes: geldig.size, totaal, lijnen: volle, vol: geldig.size === totaal };
}

export function voortgangTekst(v: Voortgang): string {
  return `${v.vakjes}/${v.totaal} vakjes · ${v.lijnen === 1 ? "1 lijn" : `${v.lijnen} lijnen`}${v.vol ? " · volle kaart!" : ""}`;
}

export function ranglijst(grootte: number, teams: BingoTeam[], vakjes: BingoVakje[], inzendingen: Inzending[]) {
  return teams.map((team) => {
    const standen = tegelStanden(vakjes, inzendingen, team.id);
    const af = new Set(vakjes.filter((v) => standen.get(v.id)?.af).map((v) => v.positie));
    return { team, voortgang: voortgang(grootte, af) };
  }).sort((a, b) => b.voortgang.lijnen - a.voortgang.lijnen || b.voortgang.vakjes - a.voortgang.vakjes
    || a.team.naam.localeCompare(b.team.naam, "nl"));
}

/** Wat kan er nog mis voordat de bingo start? Lege lijst = klaar. */
export function startProblemen(bingo: Pick<Bingo, "grootte" | "eind_op" | "aankondiging">, vakjes: unknown[],
  teams: Pick<BingoTeam, "naam" | "leden" | "rol_id">[], nu: Date = new Date()): string[] {
  const p: string[] = [];
  const nodig = bingo.grootte * bingo.grootte;
  if (vakjes.length !== nodig) p.push(`De kaart heeft ${vakjes.length} van de ${nodig} tegels.`);
  if (!teams.length) p.push("Er is nog geen team.");
  else if (!heleClan(teams)) {
    for (const t of teams) if (!t.leden.length && !t.rol_id) p.push(`${t.naam} heeft nog geen leden.`);
  }
  if (bingo.eind_op && new Date(bingo.eind_op) <= nu) p.push("De einddatum is al voorbij.");
  if (!bingo.aankondiging?.trim()) p.push("Er is nog geen startbericht.");
  return p;
}

/** "Rood (12/25 vakjes · 2 lijnen)" voor de geschiedenis; gelijk aan winnaar_tekst in de bot. */
export function winnaarTekst(uitslag: UitslagRij[] | null | undefined): string {
  if (!uitslag?.length) return "nog geen uitslag";
  const eerste = uitslag.filter((r) => r.plek === 1);
  if (!eerste.length || !(eerste[0].vakjes || eerste[0].lijnen)) return "geen winnaar";
  const r = eerste[0];
  const lijnen = r.lijnen === 1 ? "1 lijn" : `${r.lijnen} lijnen`;
  return `${eerste.map((e) => e.team).join(" en ")} (${r.vakjes}/${r.totaal} vakjes · ${lijnen})`;
}

// ------------------------------------------------------------------ opzetten in stappen
export const TEAM_KANALEN: { soort: TeamKanaal; label: string }[] = [
  { soort: "info", label: "Informatie" }, { soort: "inleveren", label: "Inleveren" },
  { soort: "chat", label: "Teamchat" }, { soort: "spraak", label: "Voice" },
];

/** Staat er nog iets van dit team in Discord? Ook een losse categorie telt. */
export const heeftKanalen = (t: Pick<BingoTeam, "kanalen">) => !!t.kanalen?.categorie || TEAM_KANALEN.some(({ soort }) => !!t.kanalen?.[soort]);
export const kanalenCompleet = (t: Pick<BingoTeam, "kanalen">) => TEAM_KANALEN.every(({ soort }) => !!t.kanalen?.[soort]);

/** Eén team zonder leden of rol = de hele clan speelt samen; eigen kanalen hebben dan geen zin. */
export const heleClan = (teams: Pick<BingoTeam, "leden" | "rol_id">[]) =>
  teams.length === 1 && !teams[0].leden.length && !teams[0].rol_id;

export type StapSleutel = "kaart" | "items" | "teams" | "kanalen" | "starten";
export type Stap = { sleutel: StapSleutel; label: string; klaar: boolean; uitleg: string };

/** De stappen om een bingo op te zetten, in volgorde, met hoe ver je bent. */
export function opzetStappen(bingo: Pick<Bingo, "grootte" | "status" | "team_kanalen">, vakjes: unknown[],
  teams: Pick<BingoTeam, "leden" | "rol_id" | "kanalen">[]): Stap[] {
  const nodig = bingo.grootte * bingo.grootte;
  const leeg = teams.filter((t) => !t.leden.length && !t.rol_id).length;
  const samen = heleClan(teams);
  const leden = teams.reduce((s, t) => s + t.leden.length, 0);
  const kanalen = samen ? "Niet nodig" : teams.length && teams.every(kanalenCompleet) ? "Staan klaar"
    : !bingo.team_kanalen ? "Uit" : bingo.status === "concept" ? "Komen bij de start" : "Nog niet gemaakt";
  const stappen: Stap[] = [
    { sleutel: "kaart", label: "Kaart", klaar: true, uitleg: `${bingo.grootte} × ${bingo.grootte}` },
    { sleutel: "items", label: "Items", klaar: vakjes.length === nodig, uitleg: `${vakjes.length} van ${nodig} tegels` },
    { sleutel: "teams", label: "Teams", klaar: samen || (teams.length > 0 && !leeg),
      uitleg: samen ? "Hele clan samen" : !teams.length ? "Nog geen teams"
        : leeg ? `${leeg} ${leeg === 1 ? "team" : "teams"} zonder leden` : `${teams.length} ${teams.length === 1 ? "team" : "teams"}, ${leden} leden` },
    { sleutel: "kanalen", label: "Kanalen", klaar: kanalen !== "Nog niet gemaakt", uitleg: kanalen },
    { sleutel: "starten", label: bingo.status === "concept" ? "Starten" : "Regels", klaar: bingo.status !== "concept",
      uitleg: bingo.status === "concept" ? "Controleren en starten" : "Herkenning" },
  ];
  // Tijdens de opzet krijgt een stap pas een vinkje als alles ervóór ook klaar is.
  if (bingo.status !== "concept") return stappen;
  return stappen.map((s, i) => ({ ...s, klaar: stappen.slice(0, i + 1).every((x) => x.klaar) }));
}

/** Plekken van tegels waarvan de gevraagde items veranderen (titel of volgorde telt niet). */
export function gewijzigdeTegels(oud: Pick<BingoVakje, "positie" | "naam" | "aliassen" | "eis">[], nieuw: VakjeInvoer[]): number[] {
  const sleutel = (v: Pick<BingoVakje, "naam" | "aliassen" | "eis">) =>
    vereist(v).sets.map((s) => s.map((o) => o.map((i) => normaliseer(i.naam)).sort().join("/")).sort().join("+")).sort().join(";");
  return oud.filter((v) => nieuw[v.positie] && sleutel(v) !== sleutel(nieuw[v.positie])).map((v) => v.positie);
}

/** Waar je verdergaat: de eerste stap die nog niet klaar is. */
export function volgendeStap(stappen: Stap[]): StapSleutel {
  return stappen.find((s) => !s.klaar)?.sleutel ?? "starten";
}

export type Planning = { start_op: string | null; eind_op: string | null };

/** Optionele start en einde uit twee datumvelden (Nederlandse tijd). Geeft de melding als het niet klopt. */
export function leesPlanning(start: string, eind: string, { moetToekomst }: { moetToekomst: boolean },
  nu: Date = new Date()): { planning: Planning } | { veld: "start_op" | "eind_op"; fout: string } {
  const lees = (w: string) => (w.trim() ? lokaalNaarUtc(w) : null);
  let van: Date | null, tot: Date | null;
  try { van = lees(start); } catch { return { veld: "start_op", fout: "Die startdatum klopt niet." }; }
  try { tot = lees(eind); } catch { return { veld: "eind_op", fout: "Die einddatum klopt niet." }; }
  if (van && tot && tot <= van) return { veld: "eind_op", fout: "Het einde moet na de start liggen." };
  if (tot && moetToekomst && tot <= nu) return { veld: "eind_op", fout: "Dat einde is al voorbij. Kies een later moment." };
  return { planning: { start_op: van?.toISOString() ?? null, eind_op: tot?.toISOString() ?? null } };
}

/** Prijsregels per plek voor een afgelopen bingo, in de vorm van event_winners. */
export function bingoWinnaars(bingo: Pick<Bingo, "id" | "titel" | "uitslag" | "prijzen" | "prijzen_uitgekeerd" | "geeindigd_op" | "created_at">) {
  return (bingo.uitslag ?? []).filter((r) => r.plek <= Math.max(3, bingo.prijzen?.length ?? 0) && r.vakjes > 0).map((r) => ({
    event_type: "BINGO", event_titel: bingo.titel, metric: "", geeindigd_op: bingo.geeindigd_op ?? bingo.created_at,
    positie: r.plek, rsn: r.team, gained: r.vakjes, event_id: `bingo:${bingo.id}`,
    prijs: bingo.prijzen?.[r.plek - 1] || null,
    prijs_uitgekeerd: (bingo.prijzen_uitgekeerd ?? []).includes(normaliseerRsn(r.team)),
  }));
}
