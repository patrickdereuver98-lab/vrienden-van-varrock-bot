// Wheel of Pets in het dashboard. Zelfde grenzen als config_uit_json in de bot (services/wiel_engine.py).

import gedeeld from "@/lib/gedeeld/pets.json";

export const CATEGORIEEN: string[] = gedeeld.categorieen;

export type WielConfig = { elke_maanden: number; aankondig_dagen: number; prijs: string; rol_id: string };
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
  return {
    elke_maanden: getal(d.elke_maanden, 1, 12),
    aankondig_dagen: getal(d.aankondig_dagen, 7, 28),
    prijs: typeof d.prijs === "string" ? d.prijs.trim().slice(0, 100) : "5.000.000 gp",
    rol_id: typeof d.rol_id === "string" && /^\d+$/.test(d.rol_id) ? d.rol_id : "",
  };
}

/** Categorieën met pets, de vaste eerst. */
export function categorieenVan(pets: WielPet[]): string[] {
  const aanwezig = new Set(pets.map((p) => p.categorie));
  return [...CATEGORIEEN.filter((c) => aanwezig.has(c)), ...[...aanwezig].filter((c) => !CATEGORIEEN.includes(c)).sort()];
}
