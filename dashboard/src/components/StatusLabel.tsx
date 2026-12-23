
import { Badge, type BadgeSoort } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import * as data from "@/lib/data";
import { totaal } from "@/lib/domein/koppelingen";
import { laadChecks } from "@/lib/verbindingen";

const SOORT: Record<ReturnType<typeof totaal>, BadgeSoort> = { ok: "goed", probleem: "fout", "let-op": "waarschuwing" };

/**
 * "Alles werkt" of "Storing: Wise Old Man" in de kop van Overzicht; details staan op Status. Zet hem in een
 * eigen Suspense-grens, zodat een trage WOM of wiki de pagina niet ophoudt.
 */
export async function StatusLabel() {
  const [inst, status] = await Promise.all([data.instellingen(), data.botStatus()]);
  // De API-sleutel is een instelling, geen koppeling: die staat alleen op de Status-pagina.
  const checks = (await laadChecks(inst, status, false)).filter((c) => c.naam !== "Wise Old Man API-sleutel");
  const stand = totaal(checks);
  const namen = checks.filter((c) => c.staat === "probleem").map((c) => c.naam).join(", ");
  return (
    <SnelLink href="/verbindingen" className="rounded-full">
      <Badge soort={SOORT[stand]}>
        {stand === "ok" ? "Alles werkt" : stand === "probleem" ? `Storing: ${namen}` : "Werkt, met een kanttekening"}
      </Badge>
    </SnelLink>
  );
}
