// Wat "Laat Gemini schrijven" meestuurt over het event of bericht. Puur.

export type VeldVraag = {
  soort_event: string; titel: string;
  /** Boss of skill. */
  onderwerp?: string;
  /** Waarden van datetime-local-velden (NL-tijd). */
  wanneer?: string; einde?: string;
  world?: string; locatie?: string; prijzen?: string;
  /** Wat staff erin wil, of anders wil aan de huidige tekst. */
  wens?: string;
  huidig?: string;
  /** Extra regels voor Gemini. */
  feiten?: string[];
  /** Invulwoorden die letterlijk in de tekst moeten blijven, bv. `{wachtwoord}`. */
  behoud?: string[];
  /** Invulwoorden die mogen maar niet hoeven, bv. `{leider}`. */
  toegestaan?: string[];
};

/** Startbericht van een drop-event; woorden tussen accolades vult de bot in. */
export const DROP_STARTTEKST =
  "**{titel}** is begonnen! Van **{start} tot {einde}**. Lever je drops in bij {kanaal}. Wachtwoord: **{wachtwoord}**";

/** Wat het tekstveld van de pagina meekrijgt: vast (servercomponent) of pas bij de klik uitgerekend. */
export type VeldBasis = Omit<VeldVraag, "wens" | "huidig">;
export type VeldBron = VeldBasis | (() => VeldBasis);
export const leesVeldBron = (bron: VeldBron): VeldBasis => (typeof bron === "function" ? bron() : bron);

/** Opdracht als staff steekwoorden of een klad in het tekstveld zelf typt. */
export const UITWERKEN = "Werk deze tekst uit tot een bericht: het kunnen steekwoorden zijn of een klad. Houd alle feiten erin en verzin niets.";
