import "server-only";

// Alle geheimen blijven op de server: geen enkele variabele begint met NEXT_PUBLIC_.

function verplicht(naam: string): string {
  const waarde = process.env[naam]?.trim();
  if (!waarde) throw new Error(`Omgevingsvariabele ${naam} ontbreekt (zie dashboard/.env.example).`);
  return waarde;
}

export const env = {
  get supabaseUrl() { return verplicht("SUPABASE_URL"); },
  get supabaseAnonKey() { return verplicht("SUPABASE_ANON_KEY"); },
  get supabaseServiceKey() { return verplicht("SUPABASE_SERVICE_ROLE_KEY"); },
  /** E-mailadressen die mogen inloggen, in kleine letters. Leeg = niemand. */
  get beheerders(): Set<string> {
    return new Set(
      (process.env.DASHBOARD_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
    );
  },
};
