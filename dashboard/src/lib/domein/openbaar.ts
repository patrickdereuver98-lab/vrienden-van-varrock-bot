/** Paden die zonder inlog bereikbaar zijn (proxy.ts); de rest stuurt naar /login. */
export const OPENBARE_PADEN = ["/login", "/aanmelden", "/auth/", "/privacy", "/voorwaarden", "/api/openbaar/"];

export function isOpenbaar(pad: string): boolean {
  return OPENBARE_PADEN.some((p) => pad.startsWith(p));
}
