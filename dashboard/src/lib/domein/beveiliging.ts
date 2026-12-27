/**
 * Content-Security-Policy: de browser voert alleen scripts uit met de nonce van dit ene verzoek, en het
 * dashboard kan nergens in een frame staan. `'unsafe-inline'` bij stijlen is nodig voor `style={…}`.
 */
export function csp(nonce: string, supabaseUrl = "", ontwikkel = false): string {
  const opslag = supabaseUrl.replace(/\/+$/, "");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${ontwikkel ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://cdn.discordapp.com https://oldschool.runescape.wiki ${opslag}`.trim(),
    "font-src 'self'",
    `connect-src 'self'${ontwikkel ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    // Het inlogformulier stuurt door naar Supabase en daarna naar Discord.
    `form-action 'self' https://discord.com ${opslag}`.trim(),
    "frame-ancestors 'none'",
  ].join("; ");
}

/** Instellingen voor de sessiecookies: alleen de server leest ze, scripts in de pagina niet. */
export const SESSIE_COOKIE = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};
