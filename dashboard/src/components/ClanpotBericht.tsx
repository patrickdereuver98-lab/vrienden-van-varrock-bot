"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { WisselBalk } from "@/components/Wissel";
import { postUpdate } from "@/lib/acties-clanpot";

export type Voorstel = { label: string; tekst: string; mutatieId?: string; donatieIds?: string[] };

/** Een voorstel kiezen, eventueel aanpassen en zelf posten. Vult de hoogte van het blok. */
export function ClanpotBericht({ voorstellen, kanaal }: { voorstellen: Voorstel[]; kanaal: string }) {
  const [keuze, setKeuze] = useState(0);
  const gekozen = voorstellen[keuze] ?? voorstellen[0];
  return (
    <ActieFormulier actie={postUpdate} className="flex min-h-full flex-col gap-3 p-4">
      {voorstellen.length > 1 && <WisselBalk keuzes={voorstellen} actief={voorstellen.indexOf(gekozen)} kies={setKeuze} label="Soort bericht" />}
      <input type="hidden" name="mutatie_id" value={gekozen.mutatieId ?? ""} />
      <input type="hidden" name="donatie_ids" value={gekozen.donatieIds?.join(",") ?? ""} />
      {/* De sleutel zet het vak opnieuw als je wisselt of de stand verandert. */}
      <textarea key={gekozen.tekst} name="tekst" aria-label="Bericht" defaultValue={gekozen.tekst} maxLength={1800} className="veld min-h-14 w-full flex-1 resize-none" />
      <div className="grid">
        <Knop bevestig={{ vraag: `Plaatsen in ${kanaal}?`, uitleg: "Iedereen in dat kanaal ziet het.", ja: "Plaatsen" }}>Posten in Discord</Knop>
      </div>
    </ActieFormulier>
  );
}
