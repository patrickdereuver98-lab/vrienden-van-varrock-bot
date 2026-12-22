// Tijden: intern UTC, invoer en weergave in Nederlandse tijd (let op zomertijd).

export const TZ = "Europe/Amsterdam";

function offsetMs(utcMs: number, tz: string): number {
  const delen = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
  );
  const alsUtc = Date.UTC(+delen.year, +delen.month - 1, +delen.day, +delen.hour, +delen.minute, +delen.second);
  return alsUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2026-12-20T20:00" (lokale Nederlandse tijd, zoals een datetime-local-veld) → Date in UTC. */
export function lokaalNaarUtc(waarde: string, tz: string = TZ): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(waarde.trim());
  if (!m) throw new Error(`Ongeldige datum/tijd '${waarde}'.`);
  const [, j, mnd, d, u, min] = m.map(Number);
  const gok = Date.UTC(j, mnd - 1, d, u, min);
  let utc = gok - offsetMs(gok, tz);
  utc = gok - offsetMs(utc, tz); // tweede ronde voor de zomertijdovergang
  return new Date(utc);
}

const formaten = {
  kort: { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" },
  datum: { day: "2-digit", month: "2-digit", year: "numeric" },
  lang: { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" },
  seconden: { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

/** ISO-tijd uit de database als Nederlandse tijd, bv. "20-12-2026 20:00". */
export function toonTijd(waarde: string | Date | null | undefined, formaat: keyof typeof formaten = "lang"): string {
  if (!waarde) return "—";
  const datum = typeof waarde === "string" ? new Date(waarde) : waarde;
  if (Number.isNaN(datum.getTime())) return "—";
  return new Intl.DateTimeFormat("nl-NL", { timeZone: TZ, ...formaten[formaat] }).format(datum).replace(",", "");
}

/** Vandaag in Nederland als YYYY-MM-DD. */
export function vandaagLokaal(nu: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(nu);
}

/** "Zo lang geleden", grof, voor statusweergave. */
export function geleden(waarde: string | null | undefined, nu: Date = new Date()): string {
  if (!waarde) return "nooit";
  const sec = Math.max(0, Math.round((nu.getTime() - new Date(waarde).getTime()) / 1000));
  if (sec < 60) return `${sec} s geleden`;
  if (sec < 3600) return `${Math.round(sec / 60)} min geleden`;
  if (sec < 86400) return `${Math.round(sec / 3600)} uur geleden`;
  const dagen = Math.round(sec / 86400);
  return `${dagen} ${dagen === 1 ? "dag" : "dagen"} geleden`;
}

export function plusDagen(isoDatum: string, dagen: number): string {
  const d = new Date(`${isoDatum}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dagen);
  return d.toISOString().slice(0, 10);
}

export function dagenTussen(vanIso: string, totIso: string): number {
  return Math.round((Date.parse(`${totIso}T00:00:00Z`) - Date.parse(`${vanIso}T00:00:00Z`)) / 86_400_000);
}

/** ISO-tijd (UTC) → "2026-12-20T20:00" in Nederlandse tijd, voor een datetime-local-veld. */
export function utcNaarLokaalVeld(waarde: string | Date, tz: string = TZ): string {
  const d = typeof waarde === "string" ? new Date(waarde) : waarde;
  const delen = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(d).map((p) => [p.type, p.value]));
  return `${delen.year}-${delen.month}-${delen.day}T${delen.hour}:${delen.minute}`;
}

const DAG_MAAND = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

/**
 * Waarde van een datetime-local-veld ("2026-12-19T20:00") als "zaterdag 19 december om 20:00".
 * De waarde is al NL-tijd, dus er wordt niet omgerekend. Geen geldige waarde: null.
 */
export function datumTekst(waarde: string, nu: Date = new Date()): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(waarde);
  if (!m) return null;
  const [j, mnd, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const datum = new Date(Date.UTC(j, mnd - 1, d));
  if (datum.getUTCMonth() !== mnd - 1) return null;
  // Een ander jaar erbij zeggen, anders leest een verkeerd jaartal als een datum dit jaar.
  const jaar = j === nu.getFullYear() ? "" : ` ${j}`;
  return `${DAG_MAAND.format(datum)}${jaar} om ${m[4]}:${m[5]}`;
}

const VELD = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** Waarde van een datetime-local-veld als minuten sinds 1970 (wandklok, zonder tijdzone). Ongeldig: null. */
function veldMinuten(waarde: string): number | null {
  const m = VELD.exec(waarde);
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return Number.isNaN(ms) ? null : ms / 60_000;
}

/** "2026-12-19T20:00" + 90 minuten → "2026-12-19T21:30". Op de wandklok: een week blijft 20:00 tot 20:00. */
export function veldPlusMinuten(waarde: string, minuten: number): string | null {
  const basis = veldMinuten(waarde);
  if (basis == null) return null;
  return new Date((basis + minuten) * 60_000).toISOString().slice(0, 16);
}

/** Minuten tussen twee datetime-local-waarden; null als een van beide ongeldig is. */
export function minutenTussenVelden(van: string, tot: string): number | null {
  const a = veldMinuten(van);
  const b = veldMinuten(tot);
  return a == null || b == null ? null : b - a;
}

/**
 * Getypte tijd → "HH:MM" (24 uur). Accepteert "20:00", "9.30" en "2000".
 * Met `af` (na het verlaten van het veld) mag ook alleen het uur: "20" → "20:00". Anders null.
 */
export function leesTijd(tekst: string, af = false): string | null {
  const t = tekst.trim();
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(t) ?? (af ? /^(\d{1,2})[:.]?()$/.exec(t) : null);
  if (!m) return null;
  const [uur, min] = [Number(m[1]), Number(m[2])];
  return uur < 24 && min < 60 ? `${String(uur).padStart(2, "0")}:${String(min).padStart(2, "0")}` : null;
}
