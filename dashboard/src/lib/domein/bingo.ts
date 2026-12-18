// PvM-bingo (gelijk aan src/services/bingo_engine.py in de bot): puur rekenwerk, getest.

export const MIN_GROOTTE = 3;
export const MAX_GROOTTE = 7;

export type BingoStatus = "concept" | "actief" | "afgelopen";
export type InzendingStatus = "nieuw" | "goedgekeurd" | "twijfel" | "afgekeurd";

export type Bingo = {
  id: string; titel: string; grootte: number; status: BingoStatus; automatisch: boolean; drempel: number;
  door: string | null; created_at: string;
};
export type BingoVakje = { id: string; bingo_id: string; positie: number; naam: string; aliassen: string[] };
export type BingoTeam = { id: string; bingo_id: string; naam: string; rol_id: string | null; leden: string[] };
export type AiLezing = { vakje: number | null; item: string; zekerheid: number; uitleg: string; geen_drop: boolean };
export type Inzending = {
  id: string; bingo_id: string; team_id: string | null; vakje_id: string | null; status: InzendingStatus;
  bron: "discord" | "handmatig"; naam: string | null; bestand: string | null; channel_id: string | null;
  message_id: string | null; ai: AiLezing | null; reden: string | null; beoordeeld_door: string | null;
  created_at: string;
};

export type VakjeInvoer = { naam: string; aliassen: string[] };

/**
 * Eén drop per regel; aliassen na een |, bv. "Twisted bow | tbow".
 * Lege regels tellen niet mee. Geeft een foutmelding als het aantal niet past.
 */
export function parseVakjes(tekst: string, grootte: number): { vakjes: VakjeInvoer[]; fout?: string } {
  const vakjes = tekst.split(/\r?\n/).map((r) => r.trim()).filter(Boolean).map((regel) => {
    const [naam, ...aliassen] = regel.split("|").map((d) => d.trim());
    return { naam: naam.slice(0, 80), aliassen: aliassen.filter(Boolean).map((a) => a.slice(0, 80)).slice(0, 10) };
  });
  const nodig = grootte * grootte;
  const leeg = vakjes.findIndex((v) => !v.naam);
  if (leeg >= 0) return { vakjes, fout: `Regel ${leeg + 1} heeft geen naam (alleen aliassen).` };
  if (vakjes.length !== nodig) {
    return { vakjes, fout: `Een ${grootte}×${grootte}-kaart heeft ${nodig} drops nodig; je hebt er ${vakjes.length}.` };
  }
  return { vakjes };
}

export function vakjesAlsTekst(vakjes: Pick<BingoVakje, "naam" | "aliassen" | "positie">[]): string {
  return [...vakjes].sort((a, b) => a.positie - b.positie)
    .map((v) => [v.naam, ...v.aliassen].join(" | ")).join("\n");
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

/** vakje_id → eerste goedgekeurde inzending, voor één team. */
export function afgevinkt(inzendingen: Inzending[], teamId: string): Map<string, Inzending> {
  const uit = new Map<string, Inzending>();
  for (const i of [...inzendingen].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    if (i.team_id === teamId && i.status === "goedgekeurd" && i.vakje_id && !uit.has(i.vakje_id)) uit.set(i.vakje_id, i);
  }
  return uit;
}

export function ranglijst(grootte: number, teams: BingoTeam[], vakjes: BingoVakje[], inzendingen: Inzending[]) {
  const positie = new Map(vakjes.map((v) => [v.id, v.positie]));
  return teams.map((team) => {
    const af = new Set([...afgevinkt(inzendingen, team.id).keys()].flatMap((id) => positie.has(id) ? [positie.get(id)!] : []));
    return { team, voortgang: voortgang(grootte, af) };
  }).sort((a, b) => b.voortgang.lijnen - a.voortgang.lijnen || b.voortgang.vakjes - a.voortgang.vakjes
    || a.team.naam.localeCompare(b.team.naam, "nl"));
}

/** Wat kan er nog mis voordat de bingo start? Lege lijst = klaar. */
export function startProblemen(bingo: Pick<Bingo, "grootte">, vakjes: unknown[], teams: unknown[]): string[] {
  const p: string[] = [];
  const nodig = bingo.grootte * bingo.grootte;
  if (vakjes.length !== nodig) p.push(`De kaart heeft ${vakjes.length} van de ${nodig} drops.`);
  if (!teams.length) p.push("Er is nog geen team.");
  return p;
}
