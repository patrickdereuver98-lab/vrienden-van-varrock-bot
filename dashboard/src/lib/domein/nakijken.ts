// Nakijken: welke screenshot staat open en welke komt daarna. Puur, dus testbaar.

/**
 * Oudste eerst. Staat `id` niet (meer) in de rij, bv. net beoordeeld, dan opent de oudste.
 * `later` is de volgende in de rij (rondom), of null als er maar één is.
 */
export function kiesUitRij<T extends { id: string; created_at: string }>(rij: T[], id?: string) {
  const gesorteerd = [...rij].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const plek = Math.max(0, gesorteerd.findIndex((r) => r.id === id));
  return {
    rij: gesorteerd,
    open: gesorteerd[plek] ?? null,
    later: gesorteerd.length > 1 ? gesorteerd[(plek + 1) % gesorteerd.length] : null,
  };
}
