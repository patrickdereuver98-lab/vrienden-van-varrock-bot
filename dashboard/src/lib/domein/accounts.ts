// Regels voor dashboardaccounts. Supabase Auth werkt met e-mailadressen; een account
// met alleen een gebruikersnaam krijgt daarom een intern adres op een gereserveerd
// domein (.invalid, RFC 2606) waar nooit mail naartoe gaat.

export const INTERN_DOMEIN = "gebruikers.vvv-dashboard.invalid";
export const MIN_WACHTWOORD = 10;
export const MAX_WACHTENDE_AANVRAGEN = 25;

export function normaliseerGebruikersnaam(invoer: string): string {
  return invoer.trim().toLowerCase();
}

/** Foutmelding, of null als de gebruikersnaam geldig is. */
export function controleerGebruikersnaam(naam: string): string | null {
  if (!/^[a-z0-9_.-]{3,24}$/.test(naam)) {
    return "Gebruikersnaam: 3 tot 24 tekens, alleen letters, cijfers, punt, streepje of underscore.";
  }
  return null;
}

/** Foutmelding, of null als het wachtwoord goed genoeg is. */
export function controleerWachtwoord(wachtwoord: string, herhaling: string, naam: string): string | null {
  if (wachtwoord.length < MIN_WACHTWOORD) return `Wachtwoord moet minstens ${MIN_WACHTWOORD} tekens lang zijn.`;
  if (wachtwoord.length > 72) return "Wachtwoord mag maximaal 72 tekens lang zijn.";
  if (wachtwoord.toLowerCase().includes(naam)) return "Wachtwoord mag je gebruikersnaam niet bevatten.";
  if (wachtwoord !== herhaling) return "De twee wachtwoorden zijn niet gelijk.";
  return null;
}

export function internEmail(naam: string): string {
  return `${naam}@${INTERN_DOMEIN}`;
}

/** Inlogveld accepteert een gebruikersnaam of een e-mailadres. */
export function loginNaarEmail(invoer: string): string {
  const schoon = invoer.trim().toLowerCase();
  return schoon.includes("@") ? schoon : internEmail(schoon);
}

/** Toonbare naam bij een Auth-account: gebruikersnaam voor interne adressen. */
export function toonNaam(email: string): string {
  return email.endsWith(`@${INTERN_DOMEIN}`) ? email.slice(0, -INTERN_DOMEIN.length - 1) : email;
}

/** Gebruikersnaam voor een Discord-account, afgeleid van de Discord-naam. */
export function naamUitDiscord(metadata: Record<string, unknown> | undefined): string {
  const ruw = [metadata?.name, metadata?.user_name, metadata?.full_name]
    .find((v): v is string => typeof v === "string" && v.trim() !== "") ?? "discord";
  const schoon = ruw.split("#")[0].toLowerCase().replace(/[^a-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28);
  return schoon.length >= 2 ? schoon : "discord";
}

/** Eerste vrije variant van `basis`: basis, basis-2, basis-3, … */
export function vrijeNaam(basis: string, bezet: Set<string>): string {
  if (!bezet.has(basis)) return basis;
  for (let i = 2; ; i++) if (!bezet.has(`${basis}-${i}`)) return `${basis}-${i}`;
}
