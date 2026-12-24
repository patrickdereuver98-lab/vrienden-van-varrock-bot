import { CheckCircle2 } from "lucide-react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Afstaan } from "@/components/Afstaan";
import { SnelLink } from "@/components/SnelLink";
import { startOpdracht } from "@/lib/acties";
import type { AandachtGroep, Aandachtspunt, Ernst } from "@/lib/domein/aandacht";

const STIP: Record<Ernst, string> = { fout: "bg-fout", waarschuwing: "bg-let-op", info: "bg-info" };

/** Eén knop die een bot-taak klaarzet (WOM-sync, rank-check, testbericht). */
export function TaakKnop({ taak, label, variant = "secundair", uit }: {
  taak: string; label: string; variant?: "primair" | "secundair"; uit?: boolean;
}) {
  return (
    <ActieFormulier actie={startOpdracht} className="contents">
      <input type="hidden" name="soort" value={taak} />
      <Knop variant={variant} uit={uit}>{label}</Knop>
    </ActieFormulier>
  );
}

function Punten({ punten, botOnline }: { punten: Aandachtspunt[]; botOnline: boolean }) {
  return (
    <ul className="divide-y divide-paneel-rand">
      {punten.map((p) => (
        <li key={p.id} className="flex items-center gap-3 px-5 py-2 sm:py-1">
          <div className="flex min-w-0 flex-1 gap-3 sm:items-center" title={p.uitleg}>
            <span aria-hidden className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full sm:mt-0 ${STIP[p.ernst]}`} />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-tekst sm:truncate">{p.titel}</div>
              {p.uitleg && <div className="text-hulp text-tekst-2 sm:truncate">{p.uitleg}</div>}
            </div>
          </div>
          {p.afstaan && <div className="compact shrink-0"><Afstaan id={p.afstaan} /></div>}
          {p.actie && (
            <div className="compact shrink-0">
              {p.actie.soort === "link" ? (
                <SnelLink href={p.actie.href} className="knop-secundair">
                  {p.actie.label}
                </SnelLink>
              ) : (
                <TaakKnop taak={p.actie.taak} label={p.actie.label} variant="primair" uit={!botOnline} />
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Eén lijst: wat staff moet doen eerst, maar een storing van de bot gaat voor. */
export function AandachtLijst({ punten, botOnline }: { punten: Aandachtspunt[]; botOnline: boolean }) {
  if (!punten.length) {
    return (
      <p className="flex items-center gap-2 px-5 py-4 text-sm text-goed">
        <CheckCircle2 aria-hidden className="size-4" /> Alles loopt. Er is nu niets dat je aandacht nodig heeft.
      </p>
    );
  }
  const storing = punten.some((p) => p.groep === "bot" && p.ernst === "fout");
  const eerst: AandachtGroep = storing ? "bot" : "taak";
  return <Punten punten={[...punten].sort((a, b) => Number(b.groep === eerst) - Number(a.groep === eerst))} botOnline={botOnline} />;
}
