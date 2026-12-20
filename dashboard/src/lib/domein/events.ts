import { BOSSES, SKILLS, metricLabel } from "./osrs";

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

/** Waar een event om draait: de boss of skill, of "Drop-event" (die heeft geen metric). */
export function doelVan(e: { type: string; metric: string }): string {
  return e.type === "DROP" ? "Drop-event" : metricLabel(e.metric);
}

export const MAX_PRIJZEN = 10;

/** "10M gp, 5M gp, 2M gp" of één prijs per regel → ["10M gp", "5M gp", "2M gp"] (max 10, elk max 60 tekens). */
export function parsePrijzen(tekst: string): string[] {
  const delen = tekst.split(/[\n,;]/).map((p) => p.trim().slice(0, 60)).filter(Boolean);
  return delen.slice(0, MAX_PRIJZEN);
}

/** Prijzen uit de database (jsonb) als lijst teksten; alles wat geen tekst is valt weg. */
export function prijzenUit(waarde: unknown): string[] {
  return Array.isArray(waarde) ? waarde.filter((p): p is string => typeof p === "string" && !!p.trim()) : [];
}

/** SOTW telt XP, BOTW telt kc, een drop-event telt items. */
export function eenheid(type: string): string {
  return type === "BOTW" ? "kc" : type === "DROP" ? "items" : "XP";
}

export type LiveRegel = { positie: number; rsn: string; gained: number };
export type LiveStand = { regels: LiveRegel[]; deelnemers: number; eind: boolean };

/** Live stand uit de database (door de bot geschreven), robuust tegen ontbrekende velden. */
export function liveStandUit(waarde: unknown): LiveStand | null {
  if (!waarde || typeof waarde !== "object") return null;
  const w = waarde as Partial<LiveStand>;
  const regels = Array.isArray(w.regels)
    ? w.regels.filter((r) => r && typeof r.rsn === "string" && typeof r.gained === "number" && r.gained > 0).slice(0, 10)
    : [];
  return { regels, deelnemers: typeof w.deelnemers === "number" ? w.deelnemers : regels.length, eind: !!w.eind };
}

/** "Live top 4" groeit mee met het aantal leden met voortgang (max 10). */
export function liveKop(aantal: number): string {
  return aantal ? `Live top ${aantal}` : "Live stand";
}

export const DAGEN = ["maandag", "dinsdag", "woensdag", "donderdag", "vrijdag", "zaterdag", "zondag"] as const;
