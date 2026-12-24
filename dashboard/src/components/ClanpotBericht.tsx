"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { postUpdate } from "@/lib/acties-clanpot";

export type Voorstel = { label: string; tekst: string; mutatieId?: string };

/** Een voorstel kiezen, eventueel aanpassen en zelf posten. */
export function ClanpotBericht({ voorstellen, kanaal }: { voorstellen: Voorstel[]; kanaal: string }) {
  const [keuze, setKeuze] = useState(0);
  const gekozen = voorstellen[keuze] ?? voorstellen[0];
  return (
    <ActieFormulier actie={postUpdate}>
      {voorstellen.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Soort bericht">
          {voorstellen.map((v, i) => (
            <button key={v.label} type="button" aria-pressed={v === gekozen} onClick={() => setKeuze(i)}
              className={v === gekozen ? "knop-primair knop-klein" : "knop-secundair knop-klein"}>
              {v.label}
            </button>
          ))}
        </div>
      )}
      <input type="hidden" name="mutatie_id" value={gekozen.mutatieId ?? ""} />
      {/* De sleutel zet het vak opnieuw als je wisselt of de stand verandert. */}
      <textarea key={gekozen.tekst} name="tekst" aria-label="Bericht" defaultValue={gekozen.tekst} rows={3} maxLength={1800} className="veld w-full" />
      <div className="mt-3">
        <Knop bevestig={{ vraag: `Plaatsen in ${kanaal}?`, uitleg: "Iedereen in dat kanaal ziet het.", ja: "Plaatsen" }}>Posten in Discord</Knop>
      </div>
    </ActieFormulier>
  );
}
