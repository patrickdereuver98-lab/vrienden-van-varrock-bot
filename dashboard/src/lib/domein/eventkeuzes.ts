/** De soorten waarmee "Nieuw event" begint, in de volgorde van de knoppen. */
export const EVENT_KEUZES = [
  { soort: "BOTW", naam: "Boss of the Week", uitleg: "Meeste kills telt" },
  { soort: "SOTW", naam: "Skill of the Week", uitleg: "Meeste XP telt" },
  { soort: "DROP", naam: "Drop-event", uitleg: "Spelers leveren screenshots in" },
  { soort: "BINGO", naam: "Bingo", uitleg: "Teams vinken items af" },
  { soort: "STEM", naam: "Stemming", uitleg: "Leden kiezen wat we doen" },
  { soort: "LOS", naam: "Eigen event", uitleg: "Een mass, teaching, minigame of iets anders. Prijzen kan, hoeft niet" },
] as const;

export type EventKeuze = (typeof EVENT_KEUZES)[number]["soort"];
