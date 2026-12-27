/** Paden die zonder inlog bereikbaar zijn (proxy.ts); de rest stuurt naar /login. */
export const OPENBARE_PADEN = ["/login", "/auth/", "/privacy", "/voorwaarden", "/api/openbaar/"];

export function isOpenbaar(pad: string): boolean {
  // Alleen paden die op "/" eindigen gelden ook voor alles eronder; de rest moet precies kloppen.
  return OPENBARE_PADEN.some((p) => (p.endsWith("/") ? pad.startsWith(p) : pad === p));
}
