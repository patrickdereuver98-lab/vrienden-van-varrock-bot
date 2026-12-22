import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { utcNaarLokaalVeld } from "@/lib/domein/tijd";

/** Optionele start, einde en prijzen van een bingo; bij aanmaken en in stap Kaart. */
export function BingoPlanning({ start, eind, prijzen = [] }: { start?: string | null; eind?: string | null; prijzen?: string[] | null }) {
  const lijst = prijzen ?? [];
  return (
    <>
      <div>
        <div className="grid gap-3 sm:grid-cols-2">
          <DatumTijdVeld key={`start-${start ?? ""}`} name="start_op" label="Geplande start (optioneel)" defaultValue={start ? utcNaarLokaalVeld(start) : ""} />
          <DatumTijdVeld key={`eind-${eind ?? ""}`} name="eind_op" label="Einde (optioneel)" defaultValue={eind ? utcNaarLokaalVeld(eind) : ""} />
        </div>
        <p className="mt-1 text-hulp text-tekst-3">
          Op het einde stopt de bot de bingo vanzelf. Starten doe je zelf met de knop. Leeg einde = hij loopt tot je op Stoppen klikt.
        </p>
      </div>
      <fieldset>
        <legend className="label">Prijzen per team (optioneel)</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {Array.from({ length: Math.max(3, lijst.length) }, (_, i) => (
            <input key={i} name="prijs" maxLength={60} defaultValue={lijst[i] ?? ""} aria-label={`Prijs ${i + 1}e plek`}
              placeholder={`${i + 1}e plek`} className="veld" />
          ))}
        </div>
      </fieldset>
    </>
  );
}
