import { BOSSES, SKILLS } from "./osrs";

export type EventType = "BOTW" | "SOTW";
export const EVENT_TYPES: readonly EventType[] = ["BOTW", "SOTW"];
export const MAX_DUUR_DAGEN = 31;

/** Zelfde regels als valideer_event in de bot. Geeft een foutmelding of null. */
export function valideerEvent(
  type: string, titel: string, metric: string, start: Date, eind: Date, nu: Date = new Date(),
): string | null {
  if (!titel.trim()) return "Geef het event een titel.";
  if (titel.trim().length > 90) return "De titel mag maximaal 90 tekens zijn.";
  if (!EVENT_TYPES.includes(type as EventType)) return `Onbekend eventtype '${type}'. Kies BOTW of SOTW.`;
  if (type === "BOTW" && !BOSSES.includes(metric)) return `'${metric}' is geen boss die Wise Old Man bijhoudt.`;
  if (type === "SOTW" && !SKILLS.includes(metric)) return `'${metric}' is geen skill.`;
  if (eind <= start) return "De eindtijd moet na de starttijd liggen.";
  if (eind <= nu) return "Dit event zou al voorbij zijn. Kies een eindtijd in de toekomst.";
  if (eind.getTime() - start.getTime() > MAX_DUUR_DAGEN * 86_400_000) return "Een event mag maximaal 31 dagen duren.";
  return null;
}

export const STATUS_LABELS: Record<string, string> = {
  gepland: "Gepland", actief: "Loopt", afgelopen: "Afgelopen", annuleren: "Wordt geannuleerd", geannuleerd: "Geannuleerd",
};
