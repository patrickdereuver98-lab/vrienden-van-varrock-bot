// Regels voor dashboardaccounts. Inloggen kan alleen met Discord. Oude accounts met alleen een
// gebruikersnaam hebben een intern adres op een gereserveerd domein (.invalid, RFC 2606).

export const INTERN_DOMEIN = "gebruikers.vvv-dashboard.invalid";
export const MAX_WACHTENDE_AANVRAGEN = 25;

/** Is deze sessie echt via Discord (OAuth) ontstaan? `amr` komt uit het ondertekende token. */
export function viaDiscord(amr: unknown, appMetadata: Record<string, unknown> | undefined): boolean {
  const oauth = Array.isArray(amr) && amr.some((m) => m === "oauth" || (m as { method?: unknown })?.method === "oauth");
  const providers = appMetadata?.providers;
  return oauth && Array.isArray(providers) && providers.includes("discord");
}

/**
 * Heeft Discord zelf dit e-mailadres bevestigd? Alleen dan telt het voor DASHBOARD_ADMIN_EMAILS:
 * het adres van een Auth-account alleen zegt niet dat de Discord-gebruiker het ook bezit.
 */
export function discordBevestigt(
  email: string, identities: { provider: string; identity_data?: Record<string, unknown> }[] | undefined,
): boolean {
  return (identities ?? []).some((i) => i.provider === "discord" && i.identity_data?.email_verified === true
    && String(i.identity_data.email ?? "").toLowerCase() === email);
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
