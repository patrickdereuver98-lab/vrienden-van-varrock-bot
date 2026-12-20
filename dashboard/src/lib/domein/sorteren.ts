// Sorteren van tabellen via de URL (?sort=dagen of ?sort=-dagen), zodat een link de sortering bewaart.

export type Sortering = { sleutel: string; aflopend: boolean };

/** "-dagen" → { sleutel: "dagen", aflopend: true }; onbekend → de standaard. */
export function leesSortering(waarde: string | undefined, toegestaan: readonly string[], standaard: Sortering): Sortering {
  if (!waarde) return standaard;
  const aflopend = waarde.startsWith("-");
  const sleutel = aflopend ? waarde.slice(1) : waarde;
  return toegestaan.includes(sleutel) ? { sleutel, aflopend } : standaard;
}

/** Waarde voor ?sort= na een klik op een kolom: dezelfde kolom draait om, een nieuwe begint bij `eerst`. */
export function volgendeSortering(huidig: Sortering, sleutel: string, eerstAflopend = false): string {
  const aflopend = huidig.sleutel === sleutel ? !huidig.aflopend : eerstAflopend;
  return aflopend ? `-${sleutel}` : sleutel;
}

/** Stabiel sorteren; lege waarden (null) altijd onderaan, welke kant je ook op sorteert. */
export function sorteerOp<T>(rijen: T[], waarde: (r: T) => string | number | null, aflopend: boolean): T[] {
  return rijen
    .map((r, i) => ({ r, i, w: waarde(r) }))
    .sort((a, b) => {
      if (a.w == null || b.w == null) return a.w == null && b.w == null ? a.i - b.i : a.w == null ? 1 : -1;
      const v = typeof a.w === "number" && typeof b.w === "number" ? a.w - b.w : String(a.w).localeCompare(String(b.w), "nl");
      return (aflopend ? -v : v) || a.i - b.i;
    })
    .map((x) => x.r);
}
