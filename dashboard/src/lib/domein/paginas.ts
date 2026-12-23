/** Supabase geeft hooguit 1000 rijen per verzoek. */
export const PAGINA = 1000;

/**
 * Haalt rijen per pagina op tot alles binnen is (of `max` bereikt is). `haal` krijgt de grenzen voor
 * `.range(van, tot)` en moet altijd in dezelfde, unieke volgorde sorteren.
 */
export async function allePaginas<T>(haal: (van: number, tot: number) => PromiseLike<T[]>, max = Infinity): Promise<T[]> {
  const rijen: T[] = [];
  while (rijen.length < max) {
    const vraag = Math.min(PAGINA, max - rijen.length);
    const deel = await haal(rijen.length, rijen.length + vraag - 1);
    rijen.push(...deel);
    if (deel.length < vraag) break;
  }
  return rijen;
}
