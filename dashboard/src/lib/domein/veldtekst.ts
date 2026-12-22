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
};

/** Startbericht van een drop-event; woorden tussen accolades vult de bot in. */
export const DROP_STARTTEKST =
  "**{titel}** is begonnen! Van **{start} tot {einde}**. Lever je drops in bij {kanaal}. Wachtwoord: **{wachtwoord}**";
