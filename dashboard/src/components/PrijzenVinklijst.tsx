"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Keuzelijst } from "@/components/Keuzelijst";
import { zetPrijzenUitgekeerd } from "@/lib/acties-events";

export type OpenPrijs = { sleutel: string; rsn: string; prijs: string; event: string; plek: number; datum: string };

/** Open prijzen; meerdere tegelijk afvinken als uitgekeerd. */
export function PrijzenVinklijst({ prijzen, houders }: { prijzen: OpenPrijs[]; houders: { houder: string; label: string }[] }) {
  const [uitPot, setUitPot] = useState(false);
  const [keuze, setGekozen] = useState<Set<string>>(new Set());
  // Na "uitgekeerd" verdwijnen prijzen uit de lijst; hun vinkjes tellen dan niet meer mee.
  const gekozen = new Set(prijzen.map((p) => p.sleutel).filter((k) => keuze.has(k)));
  const alles = prijzen.length > 0 && gekozen.size === prijzen.length;
  const wissel = (k: string) => setGekozen(() => {
    const nieuw = new Set(gekozen);
    if (nieuw.has(k)) nieuw.delete(k); else nieuw.add(k);
    return nieuw;
  });

  return (
    <ActieFormulier actie={zetPrijzenUitgekeerd}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-tekst-2">
          <input type="checkbox" className="size-4 accent-schild" checked={alles}
            onChange={() => setGekozen(alles ? new Set() : new Set(prijzen.map((p) => p.sleutel)))} />
          Alles selecteren
        </label>
        <Knop uit={!gekozen.size}>{gekozen.size ? `${gekozen.size} uitgekeerd` : "Uitgekeerd"}</Knop>
      </div>
      <div className="mb-3 flex min-h-11 flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-tekst-2">
          <input type="checkbox" name="clanpot" value="ja" className="size-4 accent-schild" checked={uitPot} onChange={() => setUitPot(!uitPot)} />
          Betaald uit de clanpot
        </label>
        {uitPot && (
          <Keuzelijst name="houder" aria-label="Uit wiens deel van de clanpot" defaultValue="" className="veld w-full sm:w-56">
            <option value="">Uit wiens deel?</option>
            {houders.map((h) => <option key={h.houder} value={h.houder}>{h.label}</option>)}
          </Keuzelijst>
        )}
      </div>
      <ul className="divide-y divide-paneel-rand overflow-hidden rounded-lg border border-paneel-rand">
        {prijzen.map((p) => {
          const aan = gekozen.has(p.sleutel);
          return (
            <li key={p.sleutel}>
              <label className={`flex cursor-pointer items-center gap-3 px-3 py-3 transition ${aan ? "bg-goud-zacht" : "hover:bg-tekst/5"}`}>
                <input type="checkbox" name="prijs" value={p.sleutel} checked={aan} onChange={() => wissel(p.sleutel)}
                  className="size-4 shrink-0 accent-schild" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-tekst">{p.rsn} · <span className="text-goud-diep">{p.prijs}</span></span>
                  <span className="block truncate text-sm text-tekst-3">{p.plek}e plek · {p.event}</span>
                </span>
                <span className="shrink-0 text-hulp text-tekst-3">{p.datum}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </ActieFormulier>
  );
}
