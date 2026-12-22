/** Getalveld met label en uitleg, begrensd op min en max. Voor instellingenformulieren. */
export function GetalVeld({ naam, label, waarde, min, max, standaard, uitleg, beschrevenDoor }: {
  naam: string; /** Zonder label zet de omliggende rij er een. */ label?: string; beschrevenDoor?: string; waarde: unknown; min: number; max: number; standaard?: number; uitleg?: string;
}) {
  const getal = typeof waarde === "number" ? waarde : Number(waarde ?? standaard ?? min) || (standaard ?? min);
  return (
    <div>
      {label && <label className="label" htmlFor={naam}>{label}</label>}
      <input id={naam} name={naam} type="number" aria-describedby={beschrevenDoor} min={min} max={max} required
        defaultValue={Math.min(max, Math.max(min, getal))} className="veld" />
      {uitleg && <p className="mt-1 text-hulp text-tekst-3">{uitleg}</p>}
    </div>
  );
}
