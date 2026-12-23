import osrs from "@/lib/gedeeld/osrs.json";

const NAMEN: Readonly<Record<string, string>> = osrs.namen;

/** 'kreearra' → "Kree'arra", 'giant_mole' → 'Giant Mole' (zelfde als metric_label in de bot). */
export function metricLabel(metric: string): string {
  return NAMEN[metric] ?? metric.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Op alfabet van de naam die je ziet, zodat elke keuzelijst dezelfde volgorde heeft. */
const opNaam = (metrics: readonly string[]) => [...metrics].sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "nl"));

export const SKILLS: readonly string[] = opNaam(osrs.skills);
export const BOSSES: readonly string[] = opNaam(osrs.bosses);

export function formatteerGetal(n: number): string {
  return new Intl.NumberFormat("nl-NL").format(n);
}

/** Zelfde normalisatie als normaliseer_rsn in de bot. */
export function normaliseerRsn(rsn: string | null | undefined): string {
  if (!rsn) return "";
  return rsn.replace(/\u00a0/g, " ").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}
