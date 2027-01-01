// Een formulier met bewaarbalk noemt welke velden staff zelf wijzigde. Alleen die worden geschreven, zodat een
// scherm dat al even openstaat niets terugzet wat een collega of de bot intussen heeft aangepast.

export const GEWIJZIGD = "_gewijzigd";

/** De namen van de gewijzigde velden; null = het formulier stuurde ze niet mee (dan telt alles). */
export function gewijzigdeVelden(fd: FormData): Set<string> | null {
  if (!fd.has(GEWIJZIGD)) return null;
  try {
    const namen: unknown = JSON.parse(String(fd.get(GEWIJZIGD)));
    return Array.isArray(namen) ? new Set(namen.filter((n): n is string => typeof n === "string")) : null;
  } catch {
    return null;
  }
}

/** Alleen de waarden die staff wijzigde. */
export function alleenGewijzigd<T>(waarden: Record<string, T>, velden: Set<string> | null): Record<string, T> {
  return velden ? Object.fromEntries(Object.entries(waarden).filter(([k]) => velden.has(k))) : waarden;
}
