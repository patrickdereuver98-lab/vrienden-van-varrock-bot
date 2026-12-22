import { normaliseerRsn } from "./osrs";

export type Winnaar = {
  event_type: string;
  event_titel: string;
  metric: string;
  geeindigd_op: string;
  positie: number;
  rsn: string;
  gained: number;
  event_id?: string;
  prijs?: string | null;
  prijs_uitgekeerd?: boolean;
};

export type HofRegel = { positie: number; rsn: string; winsten: number; podiums: number };

/** Zelfde als hall_of_fame in de bot: winsten, dan podiums; gelijke scores delen een plek. */
export function hallOfFame(winnaars: Winnaar[], top = 50): HofRegel[] {
  const tellers = new Map<string, { winsten: number; podiums: number; naam: string; laatst: string }>();
  for (const w of winnaars) {
    if (w.positie > 3) continue; // prijswinnaars buiten het podium tellen niet mee
    if (w.event_type === "DROP" || w.event_type === "LOS" || w.event_type === "BINGO") continue; // bingo is per team // alleen BOTW en SOTW tellen mee in de hall of fame
    const sleutel = normaliseerRsn(w.rsn);
    const t = tellers.get(sleutel) ?? { winsten: 0, podiums: 0, naam: w.rsn, laatst: w.geeindigd_op };
    t.podiums += 1;
    if (w.positie === 1) t.winsten += 1;
    if (w.geeindigd_op > t.laatst) Object.assign(t, { naam: w.rsn, laatst: w.geeindigd_op });
    tellers.set(sleutel, t);
  }
  const gesorteerd = [...tellers.values()].sort(
    (a, b) => b.winsten - a.winsten || b.podiums - a.podiums || a.naam.toLowerCase().localeCompare(b.naam.toLowerCase()),
  );
  let positie = 0;
  return gesorteerd.slice(0, top).map((t, i) => {
    const vorige = gesorteerd[i - 1];
    if (!vorige || vorige.winsten !== t.winsten || vorige.podiums !== t.podiums) positie = i + 1;
    return { positie, rsn: t.naam, winsten: t.winsten, podiums: t.podiums };
  });
}
