import { Badge } from "@/components/ui";
import { aiRestTekst, aiStand } from "@/lib/domein/ai-gebruik";
import { AI_FEATURE } from "@/lib/domein/instellingen";

/** Hoeveel screenshots de AI vandaag nog kan lezen. Toont niets als er geen grens is of de AI uitstaat. */
export function AiTeller({ inst }: { inst: Record<string, unknown> }) {
  const stand = inst[`feature_${AI_FEATURE}`] === false ? null : aiStand(inst.ai_gebruik, inst.ai_max_per_dag);
  if (!stand) return null;
  return <Badge soort={stand.rest <= 3 ? "waarschuwing" : "neutraal"}>{aiRestTekst(stand)}</Badge>;
}
