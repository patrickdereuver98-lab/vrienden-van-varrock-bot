"use client";

import { useId, useState } from "react";

import { datumTekst, leesTijd } from "@/lib/domein/tijd";

/** Een volledige tijd: "9:30", "21.30" of "2130". Drie cijfers vult het verlaten van het veld aan. */
const AF_GETYPT = /^(?:(?:[01]?[0-9]|2[0-3])[:.][0-5][0-9]|(?:[01][0-9]|2[0-3])[0-5][0-9])$/;

const delen = (waarde: string) => ({ datum: waarde.slice(0, 10), tijd: waarde.slice(11, 16) });

/**
 * Datum plus tijd in 24 uur. Bewust geen `datetime-local`: die toont AM/PM als de browser Engels staat.
 * Onder dezelfde `name` gaat "2026-12-20T20:00" (NL-tijd) mee in het formulier.
 */
export function DatumTijdVeld({ id, name, label, defaultValue, value, required, onChange }: {
  id?: string; name: string; label: string; defaultValue?: string; required?: boolean;
  /** Gestuurd vanuit de ouder (bv. einde dat met de start meeschuift). */
  value?: string;
  /** Voor een voorvertoning die meeloopt. */
  onChange?: (waarde: string) => void;
}) {
  const eigenId = useId();
  const veldId = id ?? eigenId;
  const [begin] = useState(value ?? defaultValue ?? "");
  const [veld, setVeld] = useState({ ...delen(begin), waarde: begin });
  // De ouder heeft de tijd verzet: neem die over in de twee velden.
  if (value !== undefined && value !== veld.waarde) setVeld({ ...delen(value), waarde: value });

  const zet = (datum: string, tijd: string) => {
    // Half getypt ("", "21", "213") niet doorgeven: anders schuift een gekoppeld einde verkeerd mee.
    // Een optioneel veld leeg je door de datum te wissen; de tijd gaat dan mee.
    if (!required && !datum && veld.datum) tijd = "";
    const klok = AF_GETYPT.test(tijd) ? leesTijd(tijd) : null;
    const waarde = !datum ? "" : klok ? `${datum}T${klok}` : veld.waarde;
    setVeld({ datum, tijd, waarde });
    if (waarde !== veld.waarde) onChange?.(waarde);
  };

  const verplicht = required || !!veld.datum || !!veld.tijd;
  const tekst = datumTekst(veld.waarde);
  return (
    <div>
      <label className="label" htmlFor={veldId}>{label}</label>
      <div className="flex flex-wrap gap-2">
        <input id={veldId} data-veld={name} type="date" required={verplicht} value={veld.datum}
          onChange={(e) => zet(e.target.value, veld.tijd)} aria-describedby={`${veldId}-tekst`} className="veld min-w-36 flex-1" />
        <input type="text" inputMode="numeric" autoComplete="off" required={verplicht} value={veld.tijd} placeholder="20:00"
          aria-label={`${label}: tijd, 24 uur`} title="24 uur, bv. 20:00" pattern={AF_GETYPT.source.slice(1, -1)} maxLength={5}
          onChange={(e) => zet(veld.datum, e.target.value)}
          onBlur={(e) => { const klok = leesTijd(e.target.value, true); if (klok) zet(veld.datum, klok); }}
          className="veld !w-20 text-center tabular-nums" />
      </div>
      <input type="hidden" name={name} value={veld.waarde} />
      <p id={`${veldId}-tekst`} className="mt-1 text-hulp text-tekst-3" aria-live="polite">{tekst ?? "Kies een datum en tijd"}</p>
    </div>
  );
}
