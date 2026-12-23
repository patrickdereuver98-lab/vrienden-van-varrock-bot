"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { vinkRankupsAf } from "@/lib/acties-rankups";
import type { RankupMelding } from "@/lib/data";

/** Lijst met open rank-ups; meerdere tegelijk afvinken. */
export function RankupVinklijst({ meldingen, datums }: { meldingen: RankupMelding[]; datums: Record<number, string> }) {
  const [keuze, setGekozen] = useState<Set<number>>(new Set());
  // Na het afvinken verdwijnen meldingen uit de lijst; hun vinkjes tellen dan niet meer mee.
  const gekozen = new Set(meldingen.map((m) => m.id).filter((id) => keuze.has(id)));
  const alles = meldingen.length > 0 && gekozen.size === meldingen.length;

  function wissel(id: number) {
    setGekozen(() => {
      const nieuw = new Set(gekozen);
      if (nieuw.has(id)) nieuw.delete(id); else nieuw.add(id);
      return nieuw;
    });
  }

  return (
    <ActieFormulier actie={vinkRankupsAf}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-tekst-2">
          <input type="checkbox" className="size-4 accent-schild" checked={alles}
            onChange={() => setGekozen(alles ? new Set() : new Set(meldingen.map((m) => m.id)))} />
          Alles selecteren
        </label>
        <Knop uit={!gekozen.size}>
          {gekozen.size ? `${gekozen.size} afvinken` : "Afvinken"}
        </Knop>
      </div>
      <ul className="divide-y divide-paneel-rand overflow-hidden rounded-lg border border-paneel-rand">
        {meldingen.map((m) => {
          const aan = gekozen.has(m.id);
          return (
            <li key={m.id}>
              <label className={`flex cursor-pointer items-center gap-3 px-3 py-3 transition ${aan ? "bg-goud-zacht" : "hover:bg-tekst/5"}`}>
                <input type="checkbox" name="ids" value={m.id} checked={aan} onChange={() => wissel(m.id)}
                  className="size-4 shrink-0 accent-schild" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-tekst">{m.rsn ?? "Onbekend lid"}</span>
                  <span className="block text-sm text-tekst-3">
                    {m.van ?? "?"} → <span className="text-goud-diep">{m.naar ?? "?"}</span>
                  </span>
                </span>
                <span className="shrink-0 text-hulp text-tekst-3">{datums[m.id]}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </ActieFormulier>
  );
}
