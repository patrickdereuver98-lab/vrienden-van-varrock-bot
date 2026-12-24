"use client";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { wielPrijsAfstaan } from "@/lib/acties-wiel";

/** De winnaar wil de prijs niet: hij schuift door naar de volgende. */
export function Afstaan({ id, klein }: { id: string; klein?: boolean }) {
  return (
    <ActieFormulier actie={wielPrijsAfstaan} stil>
      <input type="hidden" name="id" value={id} />
      <Knop klein={klein} variant="ghost" bevestig={{ vraag: "Prijs afstaan?", uitleg: "Het bedrag komt bovenop de prijs van de eerstvolgende winnaar, en het uitbetaalbericht gaat weg.", ja: "Afstaan" }}>Afstaan</Knop>
    </ActieFormulier>
  );
}
