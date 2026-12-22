import type { ConceptInvoer } from "./bericht";

// AI-concepten en AI-voorbeelden ("trainen" met eigen templates). Puur, zonder database.

/** Wat Gemini doet en waarvoor staff voorbeelden of lessen kan geven. Gelijk aan de check in db/schema.sql. */
export const AI_SOORTEN = [
  { soort: "aankondiging", label: "Aankondiging en extra eventbericht", herkenning: false },
  { soort: "herinnering_start", label: "Herinnering vóór de start", herkenning: false },
  { soort: "herinnering_einde", label: "Laatste minuten", herkenning: false },
  { soort: "uitslag", label: "Einduitslag event", herkenning: false },
  { soort: "99", label: "Felicitatie 99", herkenning: false },
  { soort: "max", label: "Felicitatie max", herkenning: false },
  { soort: "welkom", label: "Welkomst-DM", herkenning: false },
  { soort: "bingo", label: "Bingo: screenshot herkennen", herkenning: true },
  { soort: "drop_event", label: "Drop-event: screenshot herkennen", herkenning: true },
] as const;

export type AiSoort = (typeof AI_SOORTEN)[number]["soort"];
export const EVENT_TYPES = ["BOTW", "SOTW", "LOS", "DROP"] as const;

export const TYPE_LABEL: Record<string, string> = { BOTW: "Boss of the Week", SOTW: "Skill of the Week", LOS: "Los event", DROP: "Drop-event" };

export type AiVoorbeeld = {
  id: string; soort: string; event_type: string | null; situatie: string | null; tekst: string;
  oordeel: "goed" | "fout" | null; bron: "handmatig" | "correctie" | "staff"; actief: boolean;
  door: string | null; created_at: string;
};

export type AiConcept = {
  id: string; event_id: string | null; wens: string | null; ai_tekst: string | null; tekst: string | null;
  status: "schrijven" | "klaar" | "plaatsen" | "geplaatst" | "weggegooid"; fout: string | null;
  aangevraagd_door: string | null; created_at: string; bijgewerkt_op: string;
  /** Alleen bij soort 'bericht': wat staff invulde (zie domein/bericht.ts). */
  invoer?: ConceptInvoer | null;
};

export const BRON_LABEL: Record<AiVoorbeeld["bron"], string> = {
  handmatig: "zelf toegevoegd", correctie: "correctie op concept", staff: "staffbesluit",
};

export function soortLabel(soort: string): string {
  return AI_SOORTEN.find((s) => s.soort === soort)?.label ?? soort;
}

export function isHerkenning(soort: string): boolean {
  return AI_SOORTEN.some((s) => s.soort === soort && s.herkenning);
}

/** Controle van een nieuw voorbeeld; geeft een foutmelding of null. */
export function controleerVoorbeeld(v: { soort: string; event_type: string; tekst: string; oordeel: string }): string | null {
  if (!AI_SOORTEN.some((s) => s.soort === v.soort)) return "Kies waarvoor het voorbeeld is.";
  if (v.event_type && !(EVENT_TYPES as readonly string[]).includes(v.event_type)) return "Onbekend event-type.";
  if (!v.tekst.trim()) return isHerkenning(v.soort) ? "Schrijf de les op." : "Plak of schrijf het voorbeeldbericht.";
  if (v.tekst.length > 1900) return "Maximaal 1900 tekens.";
  if (isHerkenning(v.soort) && !["goed", "fout"].includes(v.oordeel)) return "Kies of dit wel of niet goed is.";
  return null;
}

/** Heeft staff de AI-tekst echt aangepast (meer dan witruimte)? Dan wordt het een voorbeeld. */
export function isCorrectie(aiTekst: string | null | undefined, tekst: string | null | undefined): boolean {
  const schoon = (t: string | null | undefined) => (t ?? "").split(/\s+/).filter(Boolean).join(" ");
  return !!schoon(aiTekst) && !!schoon(tekst) && schoon(aiTekst) !== schoon(tekst);
}

/** Staat een concept al 5 minuten op schrijven of plaatsen? Dan hangt het (bot uit of herstart). */
export function conceptHangt(c: AiConcept | null, nu = Date.now()): boolean {
  return !!c && ["schrijven", "plaatsen"].includes(c.status) && nu - Date.parse(c.bijgewerkt_op) >= 5 * 60_000;
}

/**
 * Het concept dat bij een event in beeld hoort: het nieuwste dat nog loopt, of een net geplaatst
 * concept (10 minuten, zodat staff ziet dat het gelukt is). Anders niets.
 */
export function openConcept(concepten: AiConcept[], eventId: string, nu = Date.now()): AiConcept | null {
  const recent = (c: AiConcept) => nu - Date.parse(c.bijgewerkt_op) < 10 * 60_000;
  return concepten
    .filter((c) => c.event_id === eventId
      && (["schrijven", "klaar", "plaatsen"].includes(c.status) || (c.status === "geplaatst" && recent(c))))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}
