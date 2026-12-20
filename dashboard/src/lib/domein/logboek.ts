// Pure hulpjes voor het logboek (wie deed wat) en voor foutmeldingen uit het dashboard.

export type Wijziging = { van: unknown; naar: unknown };
export type Wijzigingen = Record<string, Wijziging>;

const leeg = (w: unknown) => w === null || w === undefined || w === "";

/** Welke velden veranderden er? Leeg, null en undefined tellen als hetzelfde. */
export function wijzigingen(oud: Record<string, unknown>, nieuw: Record<string, unknown>): Wijzigingen {
  const uit: Wijzigingen = {};
  for (const [veld, naar] of Object.entries(nieuw)) {
    const van = oud[veld];
    if (leeg(van) && leeg(naar)) continue;
    if (JSON.stringify(van) !== JSON.stringify(naar)) uit[veld] = { van: van ?? null, naar: naar ?? null };
  }
  return uit;
}

function toon(w: unknown): string {
  if (leeg(w)) return "leeg";
  if (typeof w === "boolean") return w ? "aan" : "uit";
  return typeof w === "string" ? w : JSON.stringify(w);
}

/** "rank: Protector → Bronze, vast: uit → aan", met leesbare veldnamen waar die bekend zijn. */
export function wijzigingTekst(w: Wijzigingen, labels: Record<string, string> = {}): string {
  return Object.entries(w).map(([veld, { van, naar }]) => `${labels[veld] ?? veld}: ${toon(van)} → ${toon(naar)}`).join(", ");
}

/** Periodefilter van het logboek → vanaf welk moment (ISO), of null voor alles. */
export const LOG_PERIODES: Record<string, { label: string; dagen: number }> = {
  vandaag: { label: "Laatste 24 uur", dagen: 1 }, week: { label: "Laatste 7 dagen", dagen: 7 },
  maand: { label: "Laatste 30 dagen", dagen: 30 }, kwartaal: { label: "Laatste 90 dagen", dagen: 90 },
};
export function periodeSinds(periode: string | undefined, nu: Date = new Date()): string | null {
  const p = periode && Object.hasOwn(LOG_PERIODES, periode) ? LOG_PERIODES[periode] : undefined;
  return p ? new Date(nu.getTime() - p.dagen * 86_400_000).toISOString() : null;
}

/**
 * Details van een logregel als leesbare regels. Wijzigingen ({van, naar}) als "veld: oud → nieuw",
 * andere waarden als "veld: waarde".
 */
export function detailRegels(details: Record<string, unknown> | null | undefined, labels: Record<string, string> = {}): string[] {
  if (!details) return [];
  return Object.entries(details).map(([veld, w]) => {
    const naam = labels[veld] ?? veld.replace(/_/g, " ");
    if (w && typeof w === "object" && !Array.isArray(w) && ("van" in w || "naar" in w)) {
      const { van, naar } = w as Wijziging;
      return "van" in w ? `${naam}: ${toon(van)} → ${toon(naar)}` : `${naam}: ${toon(naar)}`;
    }
    return `${naam}: ${toon(w)}`;
  });
}

/**
 * Is dit een fout van het systeem (database, bug) en niet van de invoer?
 * Validatie gooit een gewone `Error` met een uitleg voor de gebruiker; die hoort niet als storing
 * in het logboek. Databasefouten (`Opslaan mislukt`, `Database:`) en andere fouttypes (TypeError,
 * ReferenceError …) wel.
 */
export function isSysteemFout(e: unknown): boolean {
  if (!(e instanceof Error)) return true;
  // Dubbele invoer of een regel in de database (unique, check, foreign key, not-null) is een invoerfout.
  if (/duplicate key|violates (unique|check|foreign key|not-null)/i.test(e.message)) return false;
  if (/^(Opslaan mislukt|Database:)/.test(e.message)) return true;
  return e.constructor !== Error;
}

/**
 * Remt herhaalde foutregels af: dezelfde regel hooguit eens per `perRegelMs`, en in totaal
 * hooguit `maxPerMinuut` per minuut. Puur: `staat` is van de aanroeper (een Map in het geheugen).
 */
export function magLoggen(staat: Map<string, number>, regel: string, nu: number, perRegelMs = 60_000, maxPerMinuut = 20): boolean {
  for (const [k, t] of staat) if (nu - t > Math.max(perRegelMs, 60_000)) staat.delete(k);
  const vorige = staat.get(regel);
  if (vorige !== undefined && nu - vorige < perRegelMs) return false;
  if (staat.size >= maxPerMinuut) return false;
  staat.set(regel, nu);
  return true;
}

/** Korte, veilige omschrijving voor het logboek: geen querystring en hooguit 300 tekens. */
export function foutRegel(waar: string, e: unknown): string {
  const pad = waar.split("?")[0] || "/";
  const bericht = e instanceof Error ? `${e.name === "Error" ? "" : `${e.name}: `}${e.message}` : String(e);
  return `Fout op ${pad}: ${bericht}`.replace(/\s+/g, " ").slice(0, 300);
}
