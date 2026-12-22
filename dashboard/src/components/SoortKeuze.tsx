import { SoortIcoon } from "@/components/SoortIcoon";

const TEGELS = [
  ["LOS", "Los event"], ["BOTW", "BOTW"], ["SOTW", "SOTW"], ["DROP", "Drops"], ["BINGO", "Bingo"], ["STEM", "Stemming"],
] as const;
export type Soort = (typeof TEGELS)[number][0];
export const isSoort = (waarde: string | undefined): waarde is Soort => TEGELS.some(([s]) => s === waarde);
const TEGEL = "flex h-full cursor-pointer flex-col items-start gap-3 rounded-2xl bg-paneel p-3 text-sm font-semibold shadow-vlak ring-2 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-merk";

/** De zes soorten event als tegels; elke keuze opent zijn stappen op dezelfde pagina. */
export function SoortKeuze({ gekozen, onKies }: { gekozen: Soort; onKies: (soort: Soort) => void }) {
  return (
    <fieldset className="grid grid-cols-3 gap-3 sm:grid-cols-6">
      <legend className="sr-only">Soort event</legend>
      {TEGELS.map(([soort, label]) => (
        <label key={soort} className={`${TEGEL} ${gekozen === soort ? "ring-merk" : "ring-transparent hover:ring-paneel-rand"}`}>
          <input type="radio" name="soort-event" value={soort} checked={gekozen === soort} onChange={() => onKies(soort)} className="sr-only" />
          <SoortIcoon soort={soort} />{label}
        </label>
      ))}
    </fieldset>
  );
}

/** Genummerde stap in "Nieuw event". */
export function Stap({ nummer, titel, children }: { nummer: number; titel: string; children: React.ReactNode }) {
  return (
    <section className="mt-7 first:mt-0">
      <h2 className="breed mb-3 flex items-center gap-3 text-lg">
        <span aria-hidden className="grid size-7 place-items-center rounded-full bg-tekst text-sm text-white">{nummer}</span>
        {titel}
      </h2>
      {children}
    </section>
  );
}
