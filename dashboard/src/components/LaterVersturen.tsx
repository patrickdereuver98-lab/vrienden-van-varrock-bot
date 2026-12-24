"use client";

import { useState } from "react";

import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { datumTekst } from "@/lib/domein/tijd";

/** Keuze "Later versturen": standaard dicht, dan gaat het bericht gewoon meteen. */
export function useLater() {
  const [open, setOpen] = useState(false);
  const [waarde, setWaarde] = useState("");
  const tekst = datumTekst(waarde);
  return {
    open, waarde, setWaarde, tekst,
    wissel: () => { setOpen(!open); setWaarde(""); },
    sluit: () => { setOpen(false); setWaarde(""); },
    /** De knoptekst: noemt het moment zodra er is ingepland. */
    knop: (nu: string) => (!open ? nu : tekst ? `Inplannen voor ${tekst}` : "Inplannen"),
  };
}

export function LaterVersturen({ later }: { later: ReturnType<typeof useLater> }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <button type="button" aria-expanded={later.open} onClick={later.wissel}
        className="min-h-11 text-sm font-semibold text-merk underline">
        {later.open ? "Toch meteen versturen" : "Later versturen"}
      </button>
      {later.open && (
        <div className="w-full sm:max-w-sm">
          <input type="hidden" name="later" value="ja" />
          <DatumTijdVeld name="versturen_op" label="Versturen op (Nederlandse tijd)" required onChange={later.setWaarde} />
        </div>
      )}
    </div>
  );
}
