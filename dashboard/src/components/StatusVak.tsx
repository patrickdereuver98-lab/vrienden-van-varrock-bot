import { Badge, Kaart, KaartLink, type BadgeSoort } from "@/components/ui";
import * as data from "@/lib/data";
import { totaal, type CheckStaat } from "@/lib/domein/koppelingen";
import { laadChecks } from "@/lib/verbindingen";

const STAAT: Record<CheckStaat, { soort: BadgeSoort; label: string }> = {
  ok: { soort: "goed", label: "werkt" },
  probleem: { soort: "fout", label: "storing" },
  optioneel: { soort: "waarschuwing", label: "let op" },
  onbekend: { soort: "neutraal", label: "onbekend" },
};

const KOP = { ok: "Alles werkt", probleem: "Er is een storing", "let-op": "Werkt, met een kanttekening" };

/**
 * Statusvak op de startpagina: alle koppelingen in één oogopslag. Laadt los van de rest van de
 * pagina (in een Suspense-grens), zodat een trage WOM of wiki het overzicht niet ophoudt.
 */
export async function StatusVak() {
  const [inst, status] = await Promise.all([data.instellingen(), data.botStatus()]);
  // De API-sleutel is een instelling, geen koppeling: die staat alleen op de Status-pagina.
  const checks = (await laadChecks(inst, status)).filter((c) => c.naam !== "Wise Old Man API-sleutel");
  const stand = totaal(checks);
  return (
    <Kaart titel="Status" className="flex flex-col" actie={<KaartLink href="/verbindingen">Details</KaartLink>}>
      <p className={`-mt-2 mb-3 text-sm font-medium ${stand === "probleem" ? "text-fout" : stand === "ok" ? "text-goed" : "text-let-op"}`}>
        {KOP[stand]}
      </p>
      <ul className="divide-y divide-paneel-rand/60">
        {checks.map((c) => (
          <li key={c.naam} className="flex items-start justify-between gap-3 py-2 first:pt-0">
            <div className="min-w-0">
              <div className="text-sm font-medium text-white">{c.naam}</div>
              <div className="truncate text-hulp text-tekst-3" title={c.detail}>{c.detail}</div>
            </div>
            <Badge soort={STAAT[c.staat].soort}>{STAAT[c.staat].label}</Badge>
          </li>
        ))}
      </ul>
    </Kaart>
  );
}

export function StatusVakLaden() {
  return (
    <Kaart titel="Status">
      <p className="text-sm text-tekst-3">Koppelingen controleren…</p>
    </Kaart>
  );
}
