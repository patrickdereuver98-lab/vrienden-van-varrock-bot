// Tellingen voor de grafieken op het overzicht. Puur, zodat ze los te testen zijn.

import type { RankTier } from "./ranks";
import { plusDagen, vandaagLokaal } from "./tijd";

export type Punt = { label: string; waarde: number; detail: string };

const MAANDEN = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

function maandagVan(isoDatum: string): string {
  const dag = new Date(`${isoDatum}T00:00:00Z`).getUTCDay(); // 0 = zondag
  return plusDagen(isoDatum, -((dag + 6) % 7));
}

function korteDatum(isoDatum: string): string {
  return `${Number(isoDatum.slice(8, 10))} ${MAANDEN[Number(isoDatum.slice(5, 7)) - 1]}`;
}

/** Aantal per week (maandag t/m zondag, Nederlandse datum) over de laatste `weken` weken, oudste eerst. */
export function perWeek(tijden: string[], weken: number, nu: Date = new Date()): Punt[] {
  const dezeWeek = maandagVan(vandaagLokaal(nu));
  const starts = Array.from({ length: weken }, (_, i) => plusDagen(dezeWeek, -7 * (weken - 1 - i)));
  const telling = new Map(starts.map((s) => [s, 0]));
  for (const t of tijden) {
    const week = maandagVan(vandaagLokaal(new Date(t)));
    if (telling.has(week)) telling.set(week, telling.get(week)! + 1);
  }
  return starts.map((s, i) => ({
    label: i === weken - 1 ? "nu" : korteDatum(s),
    waarde: telling.get(s)!,
    detail: `Week van ${korteDatum(s)} t/m ${korteDatum(plusDagen(s, 6))}`,
  }));
}

/** Aantal per kalendermaand over de laatste `maanden` maanden, oudste eerst. Datums als YYYY-MM-DD(...). */
export function perMaand(datums: (string | null)[], maanden: number, nu: Date = new Date()): Punt[] {
  const [j, m] = vandaagLokaal(nu).split("-").map(Number);
  const sleutels = Array.from({ length: maanden }, (_, i) => {
    const d = new Date(Date.UTC(j, m - 1 - (maanden - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
  const telling = new Map(sleutels.map((s) => [s, 0]));
  for (const d of datums) {
    const s = d?.slice(0, 7);
    if (s && telling.has(s)) telling.set(s, telling.get(s)! + 1);
  }
  return sleutels.map((s) => {
    const naam = MAANDEN[Number(s.slice(5, 7)) - 1];
    return { label: naam, waarde: telling.get(s)!, detail: `${naam} ${s.slice(0, 4)}` };
  });
}

/** Leden per rank, in de volgorde van de rank-ladder. Ranks zonder leden blijven staan (met 0). */
export function perRank(ranks: (string | null)[], tiers: RankTier[]): Punt[] {
  const volgorde = [...tiers].sort((a, b) => a.sort_order - b.sort_order).map((t) => t.name);
  const telling = new Map<string, number>(volgorde.map((n) => [n, 0]));
  let onbekend = 0;
  for (const r of ranks) {
    if (r && telling.has(r)) telling.set(r, telling.get(r)! + 1);
    else onbekend++;
  }
  const punten = volgorde.map((n) => ({ label: n, waarde: telling.get(n)!, detail: n }));
  return onbekend ? [...punten, { label: "Onbekend", waarde: onbekend, detail: "Geen of onbekende rank" }] : punten;
}

/** Nette bovengrens voor een as: 1, 2, 5 of 10 × 10^n, minstens `min`. */
export function netteMax(max: number, min = 4): number {
  const doel = Math.max(max, min);
  const macht = 10 ** Math.floor(Math.log10(doel));
  return [1, 2, 2.5, 5, 10].map((f) => f * macht).find((w) => w >= doel)!;
}
