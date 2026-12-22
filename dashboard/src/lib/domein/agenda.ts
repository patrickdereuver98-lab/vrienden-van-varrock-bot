// Agenda op de Events-pagina: welke balk loopt van welke dag tot welke, en op welke regel. Puur, dus testbaar.

import { dagenTussen, plusDagen } from "./tijd";

export const AGENDA_DAGEN = 21;

/** De maandag van de week waarin `datum` (YYYY-MM-DD) valt. */
export function maandagVan(datum: string): string {
  const dag = new Date(`${datum}T00:00:00Z`).getUTCDay(); // 0 = zondag
  return plusDagen(datum, -((dag + 6) % 7));
}

export type Balk<T> = T & { begin: number; lengte: number; regel: number };

/**
 * Items (met eerste en laatste dag) binnen `dagen` dagen vanaf `start`, afgeknipt op de randen.
 * Elk item komt op de eerste regel waar het niet overlapt.
 */
export function balken<T extends { van: string; tot: string }>(items: T[], start: string, dagen = AGENDA_DAGEN): Balk<T>[] {
  const vrijVanaf: number[] = [];
  return items
    .map((item) => {
      const begin = Math.max(0, dagenTussen(start, item.van));
      const eind = Math.min(dagen - 1, dagenTussen(start, item.tot));
      return { ...item, begin, lengte: eind - begin + 1, regel: 0 };
    })
    .filter((b) => b.lengte > 0 && b.begin < dagen)
    .sort((a, b) => a.begin - b.begin || b.lengte - a.lengte)
    .map((b) => {
      let regel = vrijVanaf.findIndex((dag) => dag <= b.begin);
      if (regel < 0) regel = vrijVanaf.length;
      vrijVanaf[regel] = b.begin + b.lengte;
      return { ...b, regel };
    });
}
