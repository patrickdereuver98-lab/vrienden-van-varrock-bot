// De teller die de bot in `bot_settings.ai_gebruik` bijhoudt (src/services/ai_budget.py). Google telt per
// Amerikaanse dag, dus een teller van gisteren betekent: vandaag nog niets gebruikt.

export type AiStand = { gebruikt: number; max: number; rest: number };

/** Hoeveel AI-aanroepen er vandaag nog zijn. null = geen grens, of nog niets geteld. */
export function aiStand(gebruik: unknown, nu: Date = new Date()): AiStand | null {
  if (!gebruik || typeof gebruik !== "object") return null;
  const g = gebruik as { dag?: unknown; aantal?: unknown; max?: unknown };
  const max = Number(g.max) || 0;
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
