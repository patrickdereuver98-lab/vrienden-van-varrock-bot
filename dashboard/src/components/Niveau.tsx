import { Badge, type BadgeSoort } from "@/components/ui";
import { NIVEAUS, type Niveau } from "@/lib/domein/teamindeling";

const KLEUR: Record<Niveau, BadgeSoort> = { endgame: "goud", midgame: "info", beginner: "neutraal" };
export const NIVEAU_LABEL = Object.fromEntries(NIVEAUS.map((n) => [n.niveau, n.label])) as Record<Niveau, string>;

/** Niveau voor de bingo-teamindeling; "eigen" = door staff ingesteld in plaats van berekend. */
export function NiveauBadge({ niveau, eigen = false }: { niveau: Niveau; eigen?: boolean }) {
  return <Badge soort={KLEUR[niveau]}>{NIVEAU_LABEL[niveau]}{eigen ? " (eigen)" : ""}</Badge>;
}
