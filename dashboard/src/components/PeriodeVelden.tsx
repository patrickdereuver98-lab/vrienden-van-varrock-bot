"use client";

import { useState } from "react";

import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { minutenTussenVelden, veldPlusMinuten } from "@/lib/domein/tijd";

export type DuurKeuze = { label: string; minuten: number };

export const DUUR_EVENT: DuurKeuze[] = [
  { label: "1 dag", minuten: 1440 }, { label: "3 dagen", minuten: 3 * 1440 },
  { label: "1 week", minuten: 7 * 1440 }, { label: "2 weken", minuten: 14 * 1440 },
];
export const DUUR_ACTIVITEIT: DuurKeuze[] = [
  { label: "1 uur", minuten: 60 }, { label: "2 uur", minuten: 120 }, { label: "3 uur", minuten: 180 },
  { label: "1 dag", minuten: 1440 }, { label: "1 week", minuten: 7 * 1440 },
];
export const DUUR_DROP: DuurKeuze[] = [
  { label: "1 uur", minuten: 60 }, { label: "2 uur", minuten: 120 }, { label: "1 dag", minuten: 1440 },
];

/**
 * Start en einde. Het einde schuift mee als je de start verzet (de duur blijft gelijk),
 * en met de knoppen kies je in één klik hoe lang het event duurt.
 */
export function PeriodeVelden({ start, eind, duren = DUUR_EVENT, idVoorvoegsel = "", gestuurd = false, onWissel }: {
  start: string; eind: string; duren?: DuurKeuze[]; idVoorvoegsel?: string;
  /** `start` en `eind` komen van de ouder en kunnen van buitenaf veranderen. */
  gestuurd?: boolean;
  /** Voor een voorvertoning of hint die meeloopt. */
  onWissel?: (start: string, eind: string) => void;
}) {
  const [eigenVan, setVan] = useState(start);
  const [eigenTot, setTot] = useState(eind);
  const van = gestuurd ? start : eigenVan;
  const tot = gestuurd ? eind : eigenTot;
  const duur = minutenTussenVelden(van, tot);
  const zet = (s: string, e: string) => {
    setVan(s);
    setTot(e);
    onWissel?.(s, e);
  };
  const zetStart = (w: string) => zet(w, duur != null && duur > 0 ? veldPlusMinuten(w, duur) ?? tot : tot);
  return (
    <div className="space-y-2">
      <div className="grid gap-3 sm:grid-cols-2">
        <DatumTijdVeld id={`${idVoorvoegsel}start`} name="start" label="Start (NL-tijd)" required value={van} onChange={zetStart} />
        <DatumTijdVeld id={`${idVoorvoegsel}eind`} name="eind" label="Einde (NL-tijd)" required value={tot} onChange={(w) => zet(van, w)} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Duur">
        <span className="text-hulp text-tekst-3">Duur:</span>
        {duren.map((d) => (
          <button key={d.label} type="button" onClick={() => zet(van, veldPlusMinuten(van, d.minuten) ?? tot)}
            aria-pressed={duur === d.minuten}
            className={`rounded-full border px-3 py-1 text-hulp ${duur === d.minuten ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand text-tekst-2 hover:text-tekst"}`}>
            {d.label}
          </button>
        ))}
      </div>
    </div>
  );
}
