// Wheel of Pets in het dashboard. Zelfde grenzen als config_uit_json in de bot (services/wiel_engine.py).

import { lokaalNaarUtc, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import gedeeld from "@/lib/gedeeld/pets.json";

export const CATEGORIEEN: string[] = gedeeld.categorieen;
const BRONNEN = new Map((gedeeld.pets as { naam: string; bron?: string }[]).map((p) => [p.naam, p.bron ?? ""]));

export type WielConfig = { elke_maanden: number; aankondig_dagen: number; prijs: string; rol_id: string; rol_id_skilling: string; bericht: string };
export const WINNAAR_BERICHT = "🎉 Gefeliciteerd {winnaar}! Je hebt **{pet}** gepakt en wint **{prijs}**.\nJe prijs kun je ophalen bij {general}.";
export type WielPet = { naam: string; categorie: string; actief: boolean };
export type WielRonde = { id: string; categorie: string; pet: string; gestart_op: string; winnaar_inzending: string | null };
export type WielInzending = {
  id: string; status: string; pet: string | null; naam: string | null; rsn: string | null; reden: string | null;
  bestand: string | null; ronde_id: string | null; prijs: string | null; prijs_uitgekeerd: boolean;
  gewonnen_op: string | null; created_at: string;
};

export function configUit(waarde: unknown): WielConfig {
  const d = (waarde && typeof waarde === "object" ? waarde : {}) as Record<string, unknown>;
  const getal = (v: unknown, standaard: number, hoogste: number) => {
    const n = v === undefined || v === null || v === "" ? NaN : Number(v);
    return Number.isInteger(n) ? Math.min(hoogste, Math.max(0, n)) : standaard;
  };
  const rol = (v: unknown) => (typeof v === "string" && /^\d+$/.test(v) ? v : "");
  return {
    elke_maanden: getal(d.elke_maanden, 1, 12),
    aankondig_dagen: getal(d.aankondig_dagen, 7, 28),
    prijs: typeof d.prijs === "string" ? d.prijs.trim().slice(0, 100) : "5.000.000 gp",
    rol_id: rol(d.rol_id),
    rol_id_skilling: rol(d.rol_id_skilling),
    bericht: (typeof d.bericht === "string" ? d.bericht.replace(/\r\n/g, "\n").trim().slice(0, 1000) : "") || WINNAAR_BERICHT,
  };
}

/** Wanneer een wiel vanzelf doordraait, zoals `uiterlijk` in de bot: `maanden` later om 20:00. */
export function uiterlijk(gestart: string, maanden: number): Date | null {
  if (maanden <= 0) return null;
  const [jaar, maand, dag] = utcNaarLokaalVeld(gestart).slice(0, 10).split("-").map(Number);
  const totaal = maand - 1 + maanden;
  const j = jaar + Math.floor(totaal / 12);
  const m = (totaal % 12) + 1;
  const d = Math.min(dag, new Date(Date.UTC(j, m, 0)).getUTCDate());
  return lokaalNaarUtc(`${j}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}T20:00`);
}

/** Achter de prijs van een winnaar die hem heeft afgestaan. */
export const AFGESTAAN = "(afgestaan)";

/** "5.000.000 gp", "5m" of "500k" als getal; null als er geen bedrag in staat. */
export function gpBedrag(tekst: string): number | null {
  const m = /^(\d+(?:,\d+)?)(k|m)?(gp)?$/i.exec(tekst.replace(/[.\s]/g, ""));
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")) * (m[2]?.toLowerCase() === "m" ? 1_000_000 : m[2] ? 1_000 : 1);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export const alsGp = (n: number) => `${n.toLocaleString("nl-NL")} gp`;

/** Categorieën met pets, de vaste eerst. */
export function categorieenVan(pets: WielPet[]): string[] {
  const aanwezig = new Set(pets.map((p) => p.categorie));
  return [...CATEGORIEEN.filter((c) => aanwezig.has(c)), ...[...aanwezig].filter((c) => !CATEGORIEEN.includes(c)).sort()];
}

/** Zoeken in de petlijst: wat met de invoer begint eerst, daarna wat hem bevat. Leeg = alles. */
export function zoekPets(pets: string[], zoek: string): string[] {
  const kaal = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "");
  const q = kaal(zoek.trim());
  const opNaam = (p: string) => kaal(p).includes(q);
  const rang = (p: string) => (kaal(p).startsWith(q) || kaal(p).startsWith(`pet ${q}`) ? 0 : opNaam(p) ? 1 : 2);
  // Ook op de bron: "king black dragon" vindt Prince Black Dragon.
  return pets.filter((p) => opNaam(p) || kaal(BRONNEN.get(p) ?? "").includes(q)).sort((a, b) => rang(a) - rang(b) || a.localeCompare(b));
}
