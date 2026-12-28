
import { Plus } from "lucide-react";

import { SoortIcoon, soortNaam } from "@/components/SoortIcoon";
import { Kaart } from "@/components/ui";
import { SnelLink } from "@/components/SnelLink";
import { AGENDA_DAGEN, balken, legeDagen } from "@/lib/domein/agenda";
import { dagenTussen, plusDagen, utcNaarLokaalVeld } from "@/lib/domein/tijd";

export type AgendaItem = { sleutel: string; soort: string; titel: string; href: string; van: string; tot: string };

const VLAK: Record<string, string> = {
  BOTW: "bg-soort-botw", SOTW: "bg-soort-sotw", DROP: "bg-soort-drop",
  BINGO: "bg-soort-bingo", STEM: "bg-soort-stem", LOS: "bg-soort-los",
};
const DAG = new Intl.DateTimeFormat("nl-NL", { weekday: "short", timeZone: "UTC" });
const VOLUIT = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const DATUM = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short", timeZone: "UTC" });
const alsDatum = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Drie weken in één beeld: wat loopt, wat overlapt en waar nog niets staat. */
export function Agenda({ items, start, vandaag, eerder, later }: {
  items: AgendaItem[]; start: string; vandaag: string; eerder: string; later: string;
}) {
  const dagen = Array.from({ length: AGENDA_DAGEN }, (_, i) => plusDagen(start, i));
  const rij = balken(items, start);
  const nu = dagenTussen(start, vandaag);
  const leeg = legeDagen(items, start, utcNaarLokaalVeld(new Date()));
  const regels = Math.max(1, ...rij.map((b) => b.regel + 1));
  return (
    <Kaart titel="Agenda" uitleg={`${DATUM.format(alsDatum(start))} tot en met ${DATUM.format(alsDatum(dagen.at(-1)!))}${leeg.some(Boolean) ? ". Tik op een lege dag om daar een event te plannen." : ""}`}
      actie={
        <div className="flex gap-1">
          <SnelLink href={eerder} scroll={false} className="knop-secundair">Eerder</SnelLink>
          <SnelLink href={later} scroll={false} className="knop-secundair">Later</SnelLink>
        </div>
      }>
      <div className="relative overflow-x-auto" tabIndex={0} role="group" aria-label="Agenda, scrol opzij op een klein scherm">
        <div className="relative min-w-[44rem]">
          {/* Eén vlak per lege dag, onder de balken: aantikken opent Nieuw event op die dag. */}
          <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${AGENDA_DAGEN}, minmax(0, 1fr))` }}>
            {leeg.map((begin, i) => (begin ? (
              <SnelLink key={begin} href={`/events/nieuw?start=${begin}`} title="Nieuw event op deze dag"
                aria-label={`Nieuw event op ${VOLUIT.format(alsDatum(dagen[i]))}`}
                className="group flex items-end justify-center rounded-lg pb-2 text-tekst-3 hover:bg-goud-zacht hover:text-merk">
                <Plus aria-hidden className="size-4 opacity-40 group-hover:opacity-100" />
              </SnelLink>
            ) : <span key={dagen[i]} />))}
          </div>
          <div aria-hidden className="pointer-events-none relative grid text-center" style={{ gridTemplateColumns: `repeat(${AGENDA_DAGEN}, minmax(0, 1fr))` }}>
            {dagen.map((d, i) => (
              <div key={d} className={`rounded-lg py-1 ${i === nu ? "bg-goud-zacht" : i % 7 > 4 ? "bg-paneel-hoog" : ""}`}>
                <div className="text-xs text-tekst-3">{DAG.format(alsDatum(d))}</div>
                <div className="breed text-sm">{alsDatum(d).getUTCDate()}</div>
              </div>
            ))}
          </div>
          <ul className="pointer-events-none relative mt-1 grid gap-y-1" style={{ gridTemplateColumns: `repeat(${AGENDA_DAGEN}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${regels}, 2rem)` }}>
            {rij.map((b) => (
              <li key={b.sleutel} className="pointer-events-auto min-w-0 px-0.5" style={{ gridColumn: `${b.begin + 1} / span ${b.lengte}`, gridRow: b.regel + 1 }}>
                <SnelLink href={b.href} title={`${b.titel} (${soortNaam(b.soort)})`}
                  className={`flex h-8 items-center rounded-lg px-2 text-xs font-semibold text-white hover:opacity-90 ${VLAK[b.soort] ?? VLAK.LOS}`}>
                  <span className="truncate">{b.titel}</span>
                  <span className="sr-only">, {soortNaam(b.soort)}, {DATUM.format(alsDatum(b.van))} tot en met {DATUM.format(alsDatum(b.tot))}</span>
                </SnelLink>
              </li>
            ))}
          </ul>
          {!rij.length && <p className="pointer-events-none relative py-2 text-center text-sm text-tekst-3">In deze weken is nog niets gepland.</p>}
        </div>
      </div>
    </Kaart>
  );
}

/** Eén regel in de eventlijst: icoon, naam, wanneer, hoe het staat en de knop. */
export function EventRegel({ soort, titel, href, knopHref, wanneer, stand, knop, primair, actie }: {
  soort: string; titel: string; href: string; knopHref: string; wanneer: string; stand?: string; knop: string; primair?: boolean;
  /** Tweede knop, bv. annuleren. */
  actie?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 sm:flex-nowrap">
      <SoortIcoon soort={soort} />
      <div className="min-w-0 flex-1 sm:flex-[2]">
        <SnelLink href={href} className="block truncate font-semibold hover:text-merk hover:underline">{titel}</SnelLink>
        <span className="block text-hulp text-tekst-3">{soortNaam(soort)}</span>
      </div>
      <div className="w-full text-sm sm:w-auto sm:flex-[2]">{wanneer}</div>
      <div className="min-w-0 flex-1 text-sm text-tekst-2 sm:flex-[3]">{stand}</div>
      {/* Vaste breedte, zodat de kolommen in elke rij recht onder elkaar staan. */}
      <div className="ml-auto flex shrink-0 items-center justify-end gap-2 sm:w-80">
        <SnelLink href={knopHref} className={primair ? "knop-primair" : "knop-secundair"}>
          {knop}<span className="sr-only">: {titel}</span>
        </SnelLink>
        {actie}
      </div>
    </li>
  );
}
