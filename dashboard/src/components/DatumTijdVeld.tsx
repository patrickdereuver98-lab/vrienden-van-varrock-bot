"use client";

import { useId, useState } from "react";

import { datumTekst } from "@/lib/domein/tijd";

/** Datum- en tijdveld met de gekozen tijd eronder in gewone woorden en 24-uursklok, zodat je niet hoeft te puzzelen met AM/PM. */
export function DatumTijdVeld({ id, name, label, defaultValue, value, required, onChange }: {
  id?: string; name: string; label: string; defaultValue?: string; required?: boolean;
  /** Gestuurd vanuit de ouder (bv. einde dat met de start meeschuift). */
  value?: string;
  /** Voor een voorvertoning die meeloopt. */
  onChange?: (waarde: string) => void;
}) {
  const eigenId = useId();
  const veldId = id ?? eigenId;
  const [eigen, setWaarde] = useState(defaultValue ?? "");
  const waarde = value ?? eigen;
  const tekst = datumTekst(waarde);
  return (
    <div>
      <label className="label" htmlFor={veldId}>{label}</label>
      <input id={veldId} name={name} type="datetime-local" required={required} value={waarde}
        onChange={(e) => { setWaarde(e.target.value); onChange?.(e.target.value); }} aria-describedby={`${veldId}-tekst`} className="veld" />
      <p id={`${veldId}-tekst`} className="mt-1 text-hulp text-tekst-3" aria-live="polite">{tekst ?? "Kies een datum en tijd"}</p>
    </div>
  );
}
