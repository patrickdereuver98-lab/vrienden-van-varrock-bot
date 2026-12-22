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
  { soort: "pagina", titel: "Niveaus", uitleg: "Leden", href: "/leden?tab=niveaus", extra: ["beginner", "midgame", "endgame"] },
  { soort: "pagina", titel: "Naamwijzigingen", uitleg: "Leden", href: "/leden?tab=namen", extra: ["oude naam", "rsn"] },
  { soort: "pagina", titel: "Rank-ups", href: "/rankups", extra: ["afvinken", "promotie"] },
  { soort: "pagina", titel: "Events", href: "/events", extra: ["botw", "sotw", "drop"] },
  { soort: "pagina", titel: "Voorstellen", uitleg: "Events", href: "/events?tab=voorstellen", extra: ["concept"] },
  { soort: "pagina", titel: "Alle events", uitleg: "Events", href: "/events?tab=planning", extra: ["planning", "agenda"] },
  { soort: "pagina", titel: "PvM-bingo", uitleg: "Events", href: "/bingo" },
  { soort: "pagina", titel: "Stemevent", uitleg: "Events", href: "/events/stemmen", extra: ["stemmen", "poll", "leden laten kiezen"] },
  { soort: "pagina", titel: "Prijzen", uitleg: "Events", href: "/winnaars?tab=prijzen", extra: ["uitkeren", "winnaars", "prijs"] },
  { soort: "pagina", titel: "Leaderboard", uitleg: "Events", href: "/winnaars?tab=leaderboard", extra: ["hall of fame", "winnaars", "geschiedenis"] },
  { soort: "pagina", titel: "Event-instellingen", uitleg: "Events", href: "/events/instellingen", extra: ["standaardprijzen", "live top", "voorstellen"] },
  { soort: "pagina", titel: "Berichten en polls", href: "/berichten", extra: ["template"] },
  { soort: "pagina", titel: "Geplaatste berichten", uitleg: "Berichten", href: "/berichten?tab=geplaatst" },
  { soort: "pagina", titel: "Instellingen", href: "/instellingen", extra: ["functies", "testmodus", "prefix"] },
  { soort: "pagina", titel: "Kanalen en tijden", uitleg: "Instellingen", href: "/instellingen?tab=kanalen", extra: ["kanaal", "channel"] },
  { soort: "pagina", titel: "Rank-ladder", uitleg: "Leden", href: "/rank-ladder", extra: ["rol", "dagen"] },
  { soort: "pagina", titel: "Staff-rol", uitleg: "Instellingen", href: "/instellingen", extra: ["captain", "staff"] },
  { soort: "pagina", titel: "AI", uitleg: "Bot", href: "/ai", extra: ["gemini", "ai-limieten", "ai-opdrachten"], alleenEigenaar: true },
  { soort: "pagina", titel: "Vaste teksten", uitleg: "Berichten", href: "/teksten", extra: ["welkom", "regels", "felicitatie"] },
  { soort: "pagina", titel: "Status", href: "/verbindingen", extra: ["verbindingen", "wom", "sync", "bot"] },
  { soort: "pagina", titel: "Logboek", href: "/logboek", extra: ["log", "wie deed wat"] },
  { soort: "actie", titel: "Nieuw BOTW of SOTW", href: "/events?nieuw=1", extra: ["event plannen", "boss", "skill"] },
  { soort: "actie", titel: "Nieuw drop-event", href: "/events?drop=1", extra: ["barrows"] },
  { soort: "actie", titel: "Nieuwe bingo", href: "/bingo#nieuwe-bingo" },
  { soort: "actie", titel: "Bericht plaatsen", href: "/berichten?tab=templates" },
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
