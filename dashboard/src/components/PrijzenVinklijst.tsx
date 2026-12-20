"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { zetPrijzenUitgekeerd } from "@/lib/acties-events";

export type OpenPrijs = { sleutel: string; rsn: string; prijs: string; event: string; plek: number; datum: string };

/** Open prijzen; meerdere tegelijk afvinken als uitgekeerd. */
export function PrijzenVinklijst({ prijzen }: { prijzen: OpenPrijs[] }) {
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
          <input type="checkbox" className="size-4 accent-[var(--color-goud)]" checked={alles}
            onChange={() => setGekozen(alles ? new Set() : new Set(prijzen.map((p) => p.sleutel)))} />
          Alles selecteren
        </label>
        <Knop uit={!gekozen.size}>{gekozen.size ? `${gekozen.size} uitgekeerd` : "Uitgekeerd"}</Knop>
      </div>
      <ul className="divide-y divide-paneel-rand overflow-hidden rounded-lg border border-paneel-rand">
        {prijzen.map((p) => {
          const aan = gekozen.has(p.sleutel);
          return (
            <li key={p.sleutel}>
              <label className={`flex cursor-pointer items-center gap-3 px-3 py-3 transition ${aan ? "bg-goud/[0.08]" : "hover:bg-white/[0.03]"}`}>
                <input type="checkbox" name="prijs" value={p.sleutel} checked={aan} onChange={() => wissel(p.sleutel)}
                  className="size-4 shrink-0 accent-[var(--color-goud)]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-tekst">{p.rsn} · <span className="text-goud">{p.prijs}</span></span>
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
