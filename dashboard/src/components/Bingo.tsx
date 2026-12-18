import { Check } from "lucide-react";

import { ActieFormulier } from "@/components/ActieFormulier";
import { Badge, type BadgeSoort } from "@/components/ui";
import { wisselVakje } from "@/lib/acties-bingo";
import type { BingoStatus as Status, BingoVakje, Inzending, InzendingStatus } from "@/lib/domein/bingo";

const STATUS: Record<Status, { soort: BadgeSoort; label: string }> = {
  concept: { soort: "neutraal", label: "concept" },
  actief: { soort: "goed", label: "loopt" },
  afgelopen: { soort: "goud", label: "afgelopen" },
};

export function BingoStatus({ status }: { status: Status }) {
  return <Badge soort={STATUS[status].soort}>{STATUS[status].label}</Badge>;
}

const INZENDING: Record<InzendingStatus, { soort: BadgeSoort; label: string }> = {
  nieuw: { soort: "neutraal", label: "wordt gelezen" },
  goedgekeurd: { soort: "goed", label: "afgevinkt" },
  twijfel: { soort: "waarschuwing", label: "te beoordelen" },
  afgekeurd: { soort: "fout", label: "afgekeurd" },
};

export function InzendingStatusBadge({ status }: { status: InzendingStatus }) {
  return <Badge soort={INZENDING[status].soort}>{INZENDING[status].label}</Badge>;
}

/**
 * De kaart van één team. Elk vakje is een knop: klikken vinkt aan of uit.
 * `bewerkbaar` = false (bingo afgelopen) toont alleen de stand.
 */
export function KaartRaster({ bingoId, teamId, grootte, vakjes, af, bewerkbaar }: {
  bingoId: string; teamId: string; grootte: number; vakjes: BingoVakje[]; af: Map<string, Inzending>; bewerkbaar: boolean;
}) {
  const perPositie = new Map(vakjes.map((v) => [v.positie, v]));
  return (
    <ol className="grid max-w-3xl gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `repeat(${grootte}, minmax(0, 1fr))` }}>
      {Array.from({ length: grootte * grootte }, (_, positie) => {
        const vakje = perPositie.get(positie);
        const inz = vakje ? af.get(vakje.id) : undefined;
        const klasse = `relative flex aspect-square w-full flex-col items-center justify-center rounded-lg border p-1.5 text-center text-[0.7rem] leading-tight transition sm:text-xs ${
          inz ? "border-emerald-500/60 bg-emerald-500/15 text-white" : "border-paneel-rand bg-paneel-hoog text-tekst"}`;
        const inhoud = (
          <>
            <span className="absolute left-1.5 top-1 hidden text-[0.65rem] text-tekst-3 sm:block">{positie + 1}</span>
            {inz && <Check aria-hidden className="absolute right-1 top-1 hidden size-3.5 text-emerald-300 sm:block" />}
            <span className="line-clamp-3 break-words">{vakje?.naam ?? "—"}</span>
            {inz && <span className="mt-1 line-clamp-1 text-[0.65rem] text-emerald-200/80">{inz.naam}</span>}
          </>
        );
        return (
          <li key={positie}>
            {vakje && bewerkbaar ? (
              <ActieFormulier actie={wisselVakje} stil>
                <input type="hidden" name="bingo_id" value={bingoId} />
                <input type="hidden" name="team_id" value={teamId} />
                <input type="hidden" name="vakje_id" value={vakje.id} />
                <input type="hidden" name="naar" value={inz ? "uit" : "aan"} />
                <button type="submit" className={`${klasse} hover:border-goud`}
                  title={inz ? `${vakje.naam}: klik om uit te vinken` : `${vakje.naam}: klik om met de hand af te vinken`}>
                  {inhoud}
                  <span className="sr-only">{inz ? "uitvinken" : "afvinken"}</span>
                </button>
              </ActieFormulier>
            ) : <div className={klasse}>{inhoud}</div>}
          </li>
        );
      })}
    </ol>
  );
}
