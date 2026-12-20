"use client";

import { useState } from "react";

import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { minutenTussenVelden, veldPlusMinuten } from "@/lib/domein/tijd";

export type DuurKeuze = { label: string; minuten: number };

export const DUUR_EVENT: DuurKeuze[] = [
  { label: "1 dag", minuten: 1440 }, { label: "3 dagen", minuten: 3 * 1440 },
  { label: "1 week", minuten: 7 * 1440 }, { label: "2 weken", minuten: 14 * 1440 },
];
export const DUUR_DROP: DuurKeuze[] = [
  { label: "1 uur", minuten: 60 }, { label: "2 uur", minuten: 120 }, { label: "1 dag", minuten: 1440 },
];

/**
 * Start en einde. Het einde schuift mee als je de start verzet (de duur blijft gelijk),
 * en met de knoppen kies je in één klik hoe lang het event duurt.
 */
export function PeriodeVelden({ start, eind, duren = DUUR_EVENT, idVoorvoegsel = "" }: {
  start: string; eind: string; duren?: DuurKeuze[]; idVoorvoegsel?: string;
}) {
  const [van, setVan] = useState(start);
  const [tot, setTot] = useState(eind);
  const duur = minutenTussenVelden(van, tot);
  const zetStart = (w: string) => {
    setVan(w);
    if (duur != null && duur > 0) setTot(veldPlusMinuten(w, duur) ?? tot);
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <DatumTijdVeld id={`${idVoorvoegsel}start`} name="start" label="Start (NL-tijd)" required value={van} onChange={zetStart} />
        <DatumTijdVeld id={`${idVoorvoegsel}eind`} name="eind" label="Einde (NL-tijd)" required value={tot} onChange={setTot} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Duur">
        <span className="text-hulp text-tekst-3">Duur:</span>
        {duren.map((d) => (
          <button key={d.label} type="button" onClick={() => setTot(veldPlusMinuten(van, d.minuten) ?? tot)}
            aria-pressed={duur === d.minuten}
            className={`rounded-full border px-3 py-1 text-hulp ${duur === d.minuten ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-tekst-2 hover:text-white"}`}>
            {d.label}
          </button>
        ))}
      </div>
    </div>
  );
}
