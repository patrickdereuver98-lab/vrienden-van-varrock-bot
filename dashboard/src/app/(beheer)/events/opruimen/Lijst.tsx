"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { wisEvents } from "@/lib/acties-events";

export type Wisbaar = { waarde: string; titel: string; soort: string; wanneer: string; stand: string; prijzenOpen: boolean };

export function OpruimLijst({ rijen }: { rijen: Wisbaar[] }) {
  const [gekozen, setGekozen] = useState<string[]>([]);
  const [bevestiging, setBevestiging] = useState("");
  // "Alles selecteren" laat events met nog uit te keren prijzen staan: die vink je zelf aan.
  const alles = rijen.filter((r) => !r.prijzenOpen).map((r) => r.waarde);
  return (
    <ActieFormulier actie={wisEvents}>
      <label className="flex min-h-11 items-center gap-3 px-5 text-sm font-semibold">
        <input type="checkbox" checked={!!alles.length && alles.every((w) => gekozen.includes(w))}
          onChange={(e) => setGekozen(e.target.checked ? alles : [])} />
        Alles selecteren
      </label>
      <ul className="divide-y divide-paneel-rand border-y border-paneel-rand">
        {rijen.map((r) => (
          <li key={r.waarde}>
            <label className="flex min-h-12 items-center gap-3 px-5 py-2 text-sm">
              <input type="checkbox" name="wis" value={r.waarde} checked={gekozen.includes(r.waarde)}
                onChange={(e) => setGekozen((g) => (e.target.checked ? [...g, r.waarde] : g.filter((x) => x !== r.waarde)))} />
              <span className="min-w-0 flex-1"><span className="font-semibold">{r.titel}</span><span className="block text-hulp text-tekst-3">{r.soort} · {r.wanneer} · <span className={r.prijzenOpen ? "font-semibold text-let-op" : ""}>{r.stand}</span></span></span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3 p-5">
        <div>
          <label className="label" htmlFor="bevestiging">Typ WIS</label>
          <input id="bevestiging" name="bevestiging" className="veld w-32" autoComplete="off" value={bevestiging} onChange={(e) => setBevestiging(e.target.value)} />
        </div>
        <Knop variant="gevaar" uit={!gekozen.length || bevestiging.trim().toUpperCase() !== "WIS"}>
          {gekozen.length ? `${gekozen.length} definitief wissen` : "Definitief wissen"}
        </Knop>
      </div>
    </ActieFormulier>
  );
}
