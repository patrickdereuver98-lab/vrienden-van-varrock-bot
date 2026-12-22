// Indeling van het dashboard: vijf hoofdonderdelen bovenin, per onderdeel een rij tabbladen.
// Puur (geen React), zodat de indeling en "wat is actief" testbaar zijn.
//
// Volgorde = hoe vaak staff er komt: Overzicht, Events (het meeste werk), Leden, Berichten, Bot.
// Alles van één onderwerp staat bij elkaar: eventinstellingen, prijzen en leaderboard horen bij Events,
// de rank-ladder bij Leden en alle teksten van de bot bij Berichten. Bot opent met "werkt alles?".

export type Teller = "drops" | "voorstellen" | "bingo" | "prijzen" | "rankups" | "gebruikers";

export type SubItem = {
  href: string; label: string; teller?: Teller;
  alleenAdmin?: boolean; alleenEigenaar?: boolean;
  /** Is dit tabblad actief voor pad + ?tab=…? */
  actief: (pad: string, tab: string | null) => boolean;
};

export type Sectie = {
  sleutel: "overzicht" | "events" | "leden" | "berichten" | "bot";
  label: string; href: string;
  /** Paden die bij dit onderdeel horen (begin van het pad). */
  paden: string[];
  items: SubItem[];
};

const onder = (pad: string, basis: string) => pad === basis || pad.startsWith(`${basis}/`);
const precies = (basis: string) => (pad: string) => onder(pad, basis);

/** Eigen pagina's onder /events/…; de rest daar is een losse event-pagina (/events/<id>). */
export const EVENT_PAGINAS = ["instellingen", "stemmen"];
const isEventDetail = (pad: string) => {
  const m = /^\/events\/([^/]+)/.exec(pad);
  return !!m && !EVENT_PAGINAS.includes(m[1]);
};

/** Tabbladen van de winnaarspagina; oude links (?tab=hall, ?tab=geschiedenis) vallen onder Leaderboard. */
export const LEADERBOARD_TABS = ["leaderboard", "hall", "geschiedenis"];

export const SECTIES: Sectie[] = [
  { sleutel: "overzicht", label: "Overzicht", href: "/", paden: [], items: [] },
  {
    sleutel: "events", label: "Events", href: "/events", paden: ["/events", "/bingo", "/winnaars"],
    items: [
      { href: "/events", label: "Lopend", teller: "drops",
        actief: (p, t) => p === "/events" && (!t || t === "lopend") },
      { href: "/events?tab=voorstellen", label: "Voorstellen", teller: "voorstellen",
        actief: (p, t) => p === "/events" && t === "voorstellen" },
      { href: "/events?tab=planning", label: "Alle events",
        actief: (p, t) => (p === "/events" && t === "planning") || isEventDetail(p) },
      { href: "/bingo", label: "Bingo", teller: "bingo", actief: precies("/bingo") },
      { href: "/events/stemmen", label: "Stemmen", actief: precies("/events/stemmen") },
      { href: "/winnaars?tab=prijzen", label: "Prijzen", teller: "prijzen",
        actief: (p, t) => p === "/winnaars" && (!t || t === "prijzen") },
      { href: "/winnaars?tab=leaderboard", label: "Leaderboard",
        actief: (p, t) => p === "/winnaars" && !!t && LEADERBOARD_TABS.includes(t) },
      { href: "/events/instellingen", label: "Instellingen", actief: precies("/events/instellingen") },
    ],
  },
  {
    sleutel: "leden", label: "Leden", href: "/leden", paden: ["/leden", "/rankups", "/rank-ladder"],
    items: [
      { href: "/leden", label: "Leden", actief: precies("/leden") },
      { href: "/rankups", label: "Rank-ups", teller: "rankups", actief: precies("/rankups") },
      { href: "/rank-ladder", label: "Rank-ladder", actief: precies("/rank-ladder") },
    ],
  },
  {
    sleutel: "berichten", label: "Berichten", href: "/berichten", paden: ["/berichten", "/teksten"],
    items: [
      { href: "/berichten", label: "Plaatsen", actief: (p, t) => onder(p, "/berichten") && t !== "geplaatst" },
      { href: "/berichten?tab=geplaatst", label: "Geplaatst", actief: (p, t) => onder(p, "/berichten") && t === "geplaatst" },
      { href: "/teksten", label: "Vaste teksten", actief: precies("/teksten") },
    ],
  },
  {
    sleutel: "bot", label: "Bot", href: "/verbindingen",
    paden: ["/instellingen", "/ai", "/verbindingen", "/logboek", "/gebruikers"],
    items: [
      { href: "/verbindingen", label: "Status", actief: precies("/verbindingen") },
      { href: "/instellingen", label: "Instellingen", actief: precies("/instellingen") },
      { href: "/ai", label: "AI", alleenEigenaar: true, actief: precies("/ai") },
      { href: "/logboek", label: "Logboek", actief: precies("/logboek") },
      { href: "/gebruikers", label: "Gebruikers", teller: "gebruikers", alleenAdmin: true, actief: precies("/gebruikers") },
    ],
  },
];

export type Rechten = { admin: boolean; eigenaar: boolean };

/** De onderdelen met alleen de tabbladen die deze gebruiker mag zien. */
export function menuVoor({ admin, eigenaar }: Rechten): Sectie[] {
  return SECTIES.map((s) => ({
    ...s,
    items: s.items.filter((i) => (!i.alleenAdmin || admin) && (!i.alleenEigenaar || eigenaar)),
  }));
}

/** Bij welk onderdeel hoort dit pad? Overzicht als niets past. */
export function actieveSectie(secties: Sectie[], pad: string): Sectie {
  return secties.find((s) => s.paden.some((b) => onder(pad, b))) ?? secties[0];
}

/** Opgeteld aantal open dingen in een onderdeel, voor het bolletje in de hoofdbalk. */
export function sectieTeller(sectie: Sectie, tellers: Partial<Record<Teller, number>>): number {
  return sectie.items.reduce((som, i) => som + (i.teller ? tellers[i.teller] ?? 0 : 0), 0);
}
