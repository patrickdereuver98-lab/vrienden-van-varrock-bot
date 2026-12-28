// De teller die de bot in `bot_settings.ai_gebruik` bijhoudt (src/services/ai_budget.py). Google telt per
// Amerikaanse dag, dus een teller van gisteren betekent: vandaag nog niets gebruikt.

export type AiStand = { gebruikt: number; max: number; rest: number };

/** Zonder eigen instelling geldt dezelfde grens als in de bot. */
const STANDAARD_PER_DAG = 18;

/** Hoeveel AI-aanroepen er vandaag nog zijn. `perDag` = de instelling `ai_max_per_dag`; null = geen grens. */
export function aiStand(gebruik: unknown, perDag: unknown, nu: Date = new Date()): AiStand | null {
  const g = (gebruik && typeof gebruik === "object" ? gebruik : {}) as { dag?: unknown; aantal?: unknown };
  // De instelling zelf, niet de grens uit de teller: die loopt achter tot de volgende aanroep.
  const max = perDag == null || perDag === "" ? STANDAARD_PER_DAG : Number(perDag) || 0;
  if (max <= 0) return null;
  const vandaag = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(nu);
  const gebruikt = g.dag === vandaag ? Math.max(0, Number(g.aantal) || 0) : 0;
  return { gebruikt, max, rest: Math.max(0, max - gebruikt) };
}

/** "Nog 7 AI-beoordelingen vandaag", of wat er gebeurt als het op is. */
export function aiRestTekst(s: AiStand): string {
  if (!s.rest) return "AI is op voor vandaag: staff kijkt nieuwe screenshots na";
  return `Nog ${s.rest} AI-${s.rest === 1 ? "beoordeling" : "beoordelingen"} vandaag`;
}
