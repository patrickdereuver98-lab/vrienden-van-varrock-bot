import { Check } from "lucide-react";
import type { CSSProperties } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, type BadgeSoort } from "@/components/ui";
import { wisselVakje } from "@/lib/acties-bingo";
import {
  MAX_GROOTTE, MIN_GROOTTE, eisOmschrijving, type BingoStatus as Status, type BingoVakje, type InzendingStatus, type TegelStand,
} from "@/lib/domein/bingo";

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

/** Kaartgrootte kiezen uit kleine voorbeelden van het grid. */
export function GrootteKiezer({ waarde, uit = false }: { waarde: number; uit?: boolean }) {
  const groottes = Array.from({ length: MAX_GROOTTE - MIN_GROOTTE + 1 }, (_, i) => MIN_GROOTTE + i);
  return (
    <fieldset disabled={uit}>
      <legend className="label">Grid</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {groottes.map((g) => (
          <label key={g} className={`flex flex-col items-center gap-2 rounded-lg border border-paneel-rand bg-paneel-hoog px-2 py-3 text-center text-tekst-3 transition has-checked:border-merk has-checked:bg-goud-zacht has-checked:text-merk has-focus-visible:outline-2 has-focus-visible:outline-merk ${
            uit ? "opacity-60" : "cursor-pointer hover:border-tekst-3"}`}>
            <input type="radio" name="grootte" value={g} defaultChecked={g === waarde} className="sr-only" />
            <span aria-hidden className="grid size-12 gap-0.5" style={{ gridTemplateColumns: `repeat(${g}, minmax(0, 1fr))` }}>
              {Array.from({ length: g * g }, (_, i) => <span key={i} className="rounded-[1px] bg-current" />)}
            </span>
            <span className="text-sm font-medium text-tekst">{g} × {g}</span>
            <span className="text-hulp text-tekst-3">{g * g} tegels</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** CSS om één tegel uit het geüploade kaartplaatje te knippen (raster van grootte × grootte, plus eventueel een kopregel). */
function uitsnede(url: string, grootte: number, kop: boolean, positie: number): CSSProperties {
  const rijen = grootte + (kop ? 1 : 0);
  const rij = Math.floor(positie / grootte) + (kop ? 1 : 0);
  const kolom = positie % grootte;
  return {
    backgroundImage: `url("${url}")`,
    backgroundSize: `${grootte * 100}% ${rijen * 100}%`,
    backgroundPosition: `${grootte > 1 ? (kolom / (grootte - 1)) * 100 : 0}% ${rijen > 1 ? (rij / (rijen - 1)) * 100 : 0}%`,
  };
}

/**
 * De kaart van één team. Elk vakje is een knop: klikken vinkt de hele tegel aan of uit.
 * Tegels die meer nodig hebben (3x, +, sets) tonen hun stand, bv. 2/3.
 * Met een kaartplaatje zie je per tegel het plaatje; anders het wiki-icoon (als dat bekend is) en de naam.
 */
export function KaartRaster({ bingoId, teamId, grootte, vakjes, standen, bewerkbaar, achtergrond, iconen = {} }: {
  bingoId: string; teamId: string; grootte: number; vakjes: BingoVakje[]; standen: Map<string, TegelStand>;
  bewerkbaar: boolean; achtergrond?: { url: string; kop: boolean } | null;
  /** vakje-id → wiki-icoon (alleen zonder kaartplaatje) */
  iconen?: Record<string, string>;
}) {
  const perPositie = new Map(vakjes.map((v) => [v.positie, v]));
  return (
    <ol className="grid max-w-3xl gap-1 max-sm:-mx-3 sm:gap-2" style={{ gridTemplateColumns: `repeat(${grootte}, minmax(0, 1fr))` }}>
      {Array.from({ length: grootte * grootte }, (_, positie) => {
        const vakje = perPositie.get(positie);
        const stand = vakje ? standen.get(vakje.id) : undefined;
        const af = !!stand?.af;
        const plaatje = achtergrond ? uitsnede(achtergrond.url, grootte, achtergrond.kop, positie) : undefined;
        // Telefoon: hogere tegels met kleinere letters; de hoeken blijven vrij voor het vinkje en de stand.
        const hoeken = plaatje ? "" : `${af && !(vakje && iconen[vakje.id]) ? "max-sm:pt-3.5" : ""} ${af && stand?.door.length ? "max-sm:pb-7" : !af && stand && stand.nodig > 1 ? "max-sm:pb-4" : ""}`;
        const klasse = `relative flex w-full flex-col items-center justify-center overflow-hidden rounded-lg border p-0.5 text-center text-[0.625rem] leading-tight transition sm:aspect-square sm:p-1.5 sm:text-xs ${plaatje ? "aspect-square" : "aspect-[3/4]"} ${hoeken} ${
          af ? "border-goed/60 bg-goed-zacht text-tekst" : "border-paneel-rand bg-paneel-hoog text-tekst"}`;
        const titel = vakje ? `${vakje.naam}${eisOmschrijving(vakje) ? ` (${eisOmschrijving(vakje)})` : ""}` : "";
        const inhoud = (
          <>
            {plaatje && <span aria-hidden className={`absolute inset-0 ${af ? "opacity-60" : ""}`} style={plaatje} />}
            {af && plaatje && <span aria-hidden className="absolute inset-0 bg-goed/30" />}
            <span className={`absolute left-1.5 top-1 hidden text-[0.65rem] sm:block ${plaatje ? "rounded bg-black/70 px-1 text-white" : "text-tekst-3"}`}>{positie + 1}</span>
            {af && <Check aria-hidden className="absolute right-0.5 top-0.5 size-3 rounded-full bg-goed p-0.5 text-white sm:right-1 sm:top-1 sm:size-4" />}
            {plaatje
              ? <span className="sr-only">{titel}</span>
              : (
                <>
                  {vakje && iconen[vakje.id] && (
                    // eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon
                    <img src={iconen[vakje.id]} alt="" aria-hidden loading="lazy"
                      className={`mb-0.5 size-5 object-contain sm:mb-1 [image-rendering:pixelated] sm:size-9 ${af ? "opacity-70" : ""}`} />
                  )}
                  <span className="line-clamp-3 break-words">{vakje?.naam ?? "—"}</span>
                </>
              )}
            {stand && !af && stand.nodig > 1 && (
              <span className={`absolute bottom-0.5 right-0.5 rounded-full border px-1 text-[0.625rem] sm:bottom-1 sm:right-1 sm:px-1.5 sm:text-[0.65rem] tabular-nums ${stand.gehaald ? "border-goud bg-goud-zacht text-goud-diep" : "border-paneel-rand bg-paneel text-tekst-2"}`}>
                {stand.gehaald}/{stand.nodig}
              </span>
            )}
            {af && stand?.door.length ? (
              <span className={`line-clamp-2 break-words text-[0.625rem] sm:line-clamp-1 sm:mt-1 sm:text-[0.65rem] ${plaatje ? "absolute inset-x-1 bottom-1 rounded bg-goed-zacht px-1 text-goed" : "text-goed max-sm:absolute max-sm:inset-x-0.5 max-sm:bottom-0.5"}`}>
                {stand.door.join(", ")}
              </span>
            ) : null}
          </>
        );
        return (
          <li key={positie}>
            {vakje && bewerkbaar ? (
              <ActieFormulier actie={wisselVakje} stil>
                <input type="hidden" name="bingo_id" value={bingoId} />
                <input type="hidden" name="team_id" value={teamId} />
                <input type="hidden" name="vakje_id" value={vakje.id} />
                <input type="hidden" name="naar" value={af ? "uit" : "aan"} />
                <Knop stijl={`${klasse} hover:border-merk`} variant="gevaar"
                  titel={af ? `${titel}: klik om uit te vinken` : `${titel}: klik om de hele tegel met de hand af te vinken`}
                  bevestig={af ? {
                    vraag: `${vakje.naam} uitvinken?`,
                    uitleg: `${stand.inzendingen === 1 ? "De goedgekeurde drop" : `Alle ${stand.inzendingen} goedgekeurde drops`} van dit team op deze tegel ${stand.inzendingen === 1 ? "wordt" : "worden"} afgekeurd.`,
                    ja: "Uitvinken",
                  } : undefined}>
                  {inhoud}
                  <span className="sr-only">{af ? "uitvinken" : "afvinken"}</span>
                </Knop>
              </ActieFormulier>
            ) : <div className={klasse} title={titel}>{inhoud}</div>}
          </li>
        );
      })}
    </ol>
  );
}
