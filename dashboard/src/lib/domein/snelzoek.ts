// Snel zoeken (Ctrl+K): vaste pagina's en acties, en het rangschikken van treffers. Puur, dus testbaar.

import { normaliseer } from "./zoek";

export type ZoekSoort = "pagina" | "actie" | "lid" | "event" | "bingo" | "template" | "tekst";
export type ZoekTreffer = {
  soort: ZoekSoort; titel: string; uitleg?: string; href: string; extra?: string[];
  /** Alleen tonen aan de eigenaar (AI-instellingen). De pagina zelf dwingt dat ook af. */
  alleenEigenaar?: boolean;
};

/** Plekken in het dashboard waar je direct heen wilt, met woorden waarop je ze vindt. */
export const VASTE_TREFFERS: ZoekTreffer[] = [
  { soort: "pagina", titel: "Overzicht", href: "/", extra: ["home", "start", "nu nodig"] },
  { soort: "pagina", titel: "Leden", href: "/leden", extra: ["rsn", "clan"] },
  { soort: "pagina", titel: "Koppelen", uitleg: "Leden", href: "/leden?tab=koppelen", extra: ["discord", "rsn", "match", "suggestie"] },
  { soort: "pagina", titel: "Niveaus", uitleg: "Leden", href: "/leden?tab=niveaus", extra: ["beginner", "midgame", "endgame"] },
  { soort: "pagina", titel: "Naamwijzigingen", uitleg: "Leden", href: "/leden?tab=namen", extra: ["oude naam", "rsn"] },
  { soort: "pagina", titel: "Ranks", href: "/rankups", extra: ["rank-ups", "afvinken", "promotie", "te hoog", "nurse"] },
  { soort: "pagina", titel: "Events", href: "/events", extra: ["botw", "sotw", "drop", "alle events", "planning", "agenda"] },
  { soort: "pagina", titel: "PvM-bingo", uitleg: "Events", href: "/events?soort=BINGO" },
  { soort: "pagina", titel: "Wheel of Pets", uitleg: "Events", href: "/events/wiel", extra: ["wiel", "pet", "pets"] },
  { soort: "pagina", titel: "Clanpot", uitleg: "Events", href: "/events/clanpot", extra: ["spaarpot", "donatie", "uitkeren", "doneren"] },
  { soort: "pagina", titel: "Stemevent", uitleg: "Events", href: "/events/stemmen", extra: ["stemmen", "poll", "leden laten kiezen"] },
  { soort: "pagina", titel: "Prijzen", uitleg: "Events", href: "/winnaars?tab=prijzen", extra: ["uitkeren", "winnaars", "prijs"] },
  { soort: "pagina", titel: "Leaderboard", uitleg: "Events", href: "/winnaars?tab=leaderboard", extra: ["hall of fame", "winnaars", "geschiedenis"] },
  { soort: "pagina", titel: "Event-instellingen", uitleg: "Bot", href: "/instellingen?tab=events", extra: ["live top", "bingo", "eventmeldingen"] },
  { soort: "pagina", titel: "Berichten en polls", href: "/berichten", extra: ["template"] },
  { soort: "pagina", titel: "Geplaatste berichten", uitleg: "Berichten", href: "/berichten?tab=geplaatst" },
  { soort: "pagina", titel: "Instellingen", href: "/instellingen", extra: ["testmodus", "prefix", "bijnaam"] },
  { soort: "pagina", titel: "Berichten aan leden", uitleg: "Instellingen", href: "/instellingen?tab=leden", extra: ["functies", "welkom", "felicitaties", "dm"] },
  { soort: "pagina", titel: "Kanalen", uitleg: "Instellingen", href: "/instellingen?tab=kanalen", extra: ["kanaal", "channel"] },
  { soort: "pagina", titel: "Testmodus en tijden", uitleg: "Instellingen", href: "/instellingen?tab=algemeen", extra: ["testmodus", "hoe vaak", "herinnering", "sync", "prefix"] },
  { soort: "pagina", titel: "Rank-ladder", uitleg: "Bot", href: "/rank-ladder", extra: ["rol", "dagen"] },
  { soort: "pagina", titel: "Staff-rol", uitleg: "Instellingen", href: "/instellingen?tab=server", extra: ["captain", "staff", "server"] },
  { soort: "pagina", titel: "AI", uitleg: "Bot", href: "/ai", extra: ["gemini", "ai-limieten", "ai-opdrachten"], alleenEigenaar: true },
  { soort: "pagina", titel: "Vaste teksten", uitleg: "Bot", href: "/teksten", extra: ["welkom", "regels", "felicitatie"] },
  { soort: "pagina", titel: "Status", href: "/verbindingen", extra: ["verbindingen", "wom", "sync", "bot"] },
  { soort: "pagina", titel: "Verzendlog", href: "/berichten/verzendlog", extra: ["verstuurde berichten", "dm", "dms"] },
  { soort: "pagina", titel: "Logboek", href: "/logboek", extra: ["log", "wie deed wat"] },
  { soort: "pagina", titel: "Nakijken", uitleg: "Screenshots van bingo en drops", href: "/nakijken", extra: ["beoordelen", "screenshot"] },
  { soort: "actie", titel: "Nieuw event", href: "/events/nieuw", extra: ["los event", "botw", "sotw", "event plannen", "boss", "skill"] },
  { soort: "actie", titel: "Nieuw drop-event", href: "/events/nieuw?soort=DROP", extra: ["barrows"] },
  { soort: "actie", titel: "Nieuwe bingo", href: "/events/nieuw?soort=BINGO" },
  { soort: "actie", titel: "Bericht laten schrijven", href: "/berichten" },
  { soort: "actie", titel: "Stemevent maken", href: "/events/stemmen", extra: ["poll"] },
  { soort: "actie", titel: "Prijzen uitkeren", href: "/winnaars?tab=prijzen" },
];

/** 0 = titel begint ermee, 1 = een woord in de titel begint ermee, 2 = titel bevat het, 3 = alleen in de extra woorden. */
export function zoekScore(t: ZoekTreffer, invoer: string): number | null {
  const q = normaliseer(invoer);
  if (!q) return null;
  const titel = normaliseer(t.titel);
  if (titel.startsWith(q)) return 0;
  if (titel.split(" ").some((w) => w.startsWith(q))) return 1;
  if (titel.includes(q)) return 2;
  if ([t.uitleg, ...(t.extra ?? [])].some((e) => normaliseer(e).includes(q))) return 3;
  return null;
}

/** De beste vaste treffers voor de invoer, beste eerst. */
export function vasteTreffers(invoer: string, max = 6, eigenaar = false): ZoekTreffer[] {
  return VASTE_TREFFERS
    .filter((t) => eigenaar || !t.alleenEigenaar)
    .map((t, i) => ({ t, i, s: zoekScore(t, invoer) }))
    .filter((x): x is { t: ZoekTreffer; i: number; s: number } => x.s != null)
    .sort((a, b) => a.s - b.s || a.i - b.i)
    .slice(0, max)
    .map((x) => x.t);
}

/** Treffers uit de database op volgorde: wat met de invoer begint eerst, per soort in vaste volgorde. */
export function rangschik(treffers: ZoekTreffer[], invoer: string): ZoekTreffer[] {
  const volgorde: ZoekSoort[] = ["lid", "event", "bingo", "template", "tekst"];
  return treffers
    .map((t, i) => ({ t, i, s: zoekScore(t, invoer) ?? 4 }))
    .sort((a, b) => volgorde.indexOf(a.t.soort) - volgorde.indexOf(b.t.soort) || a.s - b.s || a.i - b.i)
    .map((x) => x.t);
}
