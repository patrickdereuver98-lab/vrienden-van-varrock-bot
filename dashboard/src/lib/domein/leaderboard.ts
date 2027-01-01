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

/** Een winst op het Wheel of Pets, met de RSN's die bij de speler horen. */
export type WielWinst = {
  member_id: string | null; discord_id: string | null; naam: string | null; rsn: string | null; pet: string;
  gewonnen_op: string; hoofd_rsn: string | null;
};
export type PetJager = { positie: number; naam: string; aantal: number; pets: string[] };

/** Zelfde volgorde als in de bot: meeste pets eerst, bij gelijk wie het eerst zover was. Telt niet mee bij BOTW/SOTW. */
export function petJagers(winsten: WielWinst[], naamVan: (w: WielWinst) => string): PetJager[] {
  const per = new Map<string, { naam: string; pets: string[]; laatste: number }>();
  for (const w of [...winsten].sort((a, b) => Date.parse(a.gewonnen_op) - Date.parse(b.gewonnen_op))) {
    const speler = w.member_id ?? w.discord_id ?? w.rsn ?? "";
    per.set(speler, { naam: naamVan(w), pets: [...(per.get(speler)?.pets ?? []), w.pet], laatste: Date.parse(w.gewonnen_op) });
  }
  return [...per.values()].sort((a, b) => b.pets.length - a.pets.length || a.laatste - b.laatste)
    .map((j, i) => ({ positie: i + 1, naam: j.naam, aantal: j.pets.length, pets: j.pets }));
}
