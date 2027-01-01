import gedeeld from "@/lib/gedeeld/instellingen.json";

export const FEATURES: Record<string, string> = gedeeld.features;
export const KANALEN: Record<string, string> = gedeeld.kanalen;
/** De AI-schakelaar hoort bij de AI-instellingen (alleen de eigenaar), niet bij de gewone functies. */
export const AI_FEATURE = "ai_teksten";
/** Schakelaars per plek in het dashboard: berichten aan leden en events. */
export const FEATURES_LEDEN = ["welkom", "felicitaties", "rankups", "dms", "koppelen"] as const;
export const FEATURES_EVENTS = ["events", "bingo", "wiel", "clanpot"] as const;

/** Landingsbericht (/landing in Discord): rollen en het ticketkanaal. `soort` bepaalt de keuzelijst. */
export const LANDING = [
  { sleutel: "landing_rol_akkoord", soort: "rol", label: "Rol na accepteren", uitleg: "Zet in Discord de rest van de kanalen achter deze rol" },
  { sleutel: "landing_rol_vrienden", soort: "rol", label: "Extra rol voor vrienden", uitleg: "Voor wie niet in de clan zit; komt die erbij, dan volgt de rank-rol" },
  { sleutel: "landing_ticket_kanaal", soort: "kanaal", label: "Ticketkanaal", uitleg: "De ticketknop gaat naar dit kanaal (Ticket Tool)" },
] as const;

export type GetalInstelling = {
  sleutel: string; label: string; uitleg: string; naam: string; min: number; max: number; standaard?: number;
};
export const TIJDEN: GetalInstelling[] = [
  { sleutel: "sync_interval_minutes", label: "Leden ophalen", uitleg: "Van Wise Old Man, elke … minuten", naam: "WOM-sync", min: 15, max: 1440 },
  { sleutel: "rank_check_interval_minutes", label: "Ranks controleren", uitleg: "Elke … minuten", naam: "Rank-check", min: 30, max: 10080 },
  { sleutel: "reminder_minutes", label: "Herinnering", uitleg: "Zoveel minuten vóór start en einde van een event", naam: "Herinnering", min: 5, max: 1440 },
  { sleutel: "wom_group_id", label: "Wise Old Man-groep", uitleg: "Het groep-ID van de clan", naam: "WOM-groep", min: 1, max: 10_000_000 },
];
export const EVENT_GETALLEN: GetalInstelling[] = [
  { sleutel: "stand_interval_minuten", label: "Live top 10 bijwerken", uitleg: "Elke … minuten", naam: "Live stand", min: 15, max: 1440, standaard: 60 },
];

/** Onderwerpen met één bewaarknop. `naam` staat in het logboek. */
type Onderdeel = { naam: string; schakelaars?: readonly string[]; kanalen?: readonly string[]; getallen?: GetalInstelling[]; ids?: readonly { sleutel: string }[] };
export const ONDERDELEN: Record<string, Onderdeel> = {
  algemeen: { naam: "algemeen", schakelaars: ["test_mode"], getallen: TIJDEN },
  kanalen: { naam: "kanalen", kanalen: Object.keys(KANALEN) },
  leden: { naam: "berichten aan leden", schakelaars: FEATURES_LEDEN, ids: LANDING },
  server: { naam: "staff en server" },
  events: { naam: "events", schakelaars: FEATURES_EVENTS, getallen: EVENT_GETALLEN },
};

/** Onderdelen die bij testmodus uit de echte server in gaan: [naam, schakelaar, kanaal]. Geen kanaal = een DM. */
const LIVE: readonly [string, string, string | null][] = [
  ["Rank-ups", "rankups", "ranks"], ["99's en max", "felicitaties", "gz"], ["Events", "events", "events"], ["Bingo", "bingo", "bingo"],
  ["Wheel of Pets", "wiel", "wiel"], ["Clanpot", "clanpot", "clanpot"], ["Nieuwe leden koppelen", "koppelen", "koppelen"],
  ["Welkomstbericht", "welkom", null], ["Rank en eventwinst", "dms", null],
];

/** Wat er live gaat als testmodus uit gaat, één regel per onderdeel dat aanstaat. */
export function liveOverzicht(inst: Record<string, unknown>, kanalen: readonly { id: string; naam: string }[]): string[] {
  const kanaal = (soort: string) => {
    const id = inst[`channel_${soort}`] ?? (soort === "koppelen" ? inst.channel_bot_logs : null);
    if (!id) return "geen kanaal gekozen, dus niets";
    return `#${kanalen.find((k) => k.id === String(id))?.naam ?? "onbekend kanaal"}`;
  };
  return LIVE.filter(([, feature]) => inst[`feature_${feature}`] !== false)
    .map(([naam, , soort]) => `${naam}: ${soort ? kanaal(soort) : "DM aan het lid"}${
      naam === "Events" ? "; drop-screenshots in het inleverkanaal van het event" : ""}`);
}

export const isOnderdeel = (s: string): boolean => Object.hasOwn(ONDERDELEN, s);
export const BOT = gedeeld.bot; // { prefix_standaard, prefix_max, bijnaam_max }

/** Zelfde regels als controleer_prefix in de bot. Foutmelding of null. */
export function controleerPrefix(prefix: string): string | null {
  if (!prefix || prefix.length > BOT.prefix_max) return `De prefix moet 1 tot ${BOT.prefix_max} tekens zijn.`;
  if (/\s/.test(prefix) || prefix.startsWith("/")) {
    return "De prefix mag geen spaties bevatten en niet met / beginnen (dat is voor slash-commando's).";
  }
  return null;
}

/** Zelfde regels als controleer_bijnaam in de bot. Leeg = geen bijnaam. */
export function controleerBijnaam(bijnaam: string): string | null {
  return [...bijnaam].length > BOT.bijnaam_max ? `De bijnaam mag maximaal ${BOT.bijnaam_max} tekens zijn (grens van Discord).` : null;
}

/** Kanaal- of rol-ID valideren (17 tot 20 cijfers). Leeg = null. Gooit bij ongeldige invoer. */
export function parseDiscordId(tekst: string | null | undefined): string | null {
  const schoon = (tekst ?? "").trim().replace(/^[#<@&]+/, "").replace(/>$/, "");
  if (!schoon) return null;
  if (!/^\d{17,20}$/.test(schoon)) throw new Error(`'${tekst}' is geen geldige Discord-ID (17 tot 20 cijfers).`);
  return schoon;
}

export function geheelGetal(tekst: FormDataEntryValue | null, min: number, max: number, naam: string): number {
  const n = Number(tekst);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${naam} moet een heel getal tussen ${min} en ${max} zijn.`);
  return n;
}

/**
 * `bot_settings.value` mag niet leeg (null) zijn: een leeg veld haalt de rij weg. Bot en dashboard lezen
 * een ontbrekende sleutel als leeg of standaard.
 */
export function splitsInstellingen(waarden: Record<string, unknown>) {
  const rijen = Object.entries(waarden);
  return {
    weg: rijen.filter(([, v]) => v == null).map(([key]) => key),
    zet: rijen.filter(([, v]) => v != null).map(([key, value]) => ({ key, value })),
  };
}
