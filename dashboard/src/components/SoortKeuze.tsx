import Link from "next/link";

import { SoortIcoon } from "@/components/SoortIcoon";

const TEGELS = [
  ["LOS", "Los event"], ["BOTW", "BOTW"], ["SOTW", "SOTW"], ["DROP", "Drops"], ["BINGO", "Bingo"], ["STEM", "Stemming"],
] as const;
const ELDERS: Record<string, string> = {
  DROP: "/events/nieuw?soort=DROP", BINGO: "/bingo#nieuwe-bingo", STEM: "/events/stemmen",
};
const TEGEL = "flex h-full cursor-pointer flex-col items-start gap-3 rounded-2xl bg-paneel p-3 text-sm font-semibold shadow-vlak ring-2 transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-merk";

/**
 * De zes soorten event als tegels. Met `onKies` zijn Los, BOTW en SOTW keuzerondjes in het formulier;
 * de andere drie hebben een eigen scherm en zijn links.
 */
export function SoortKeuze({ gekozen, onKies }: { gekozen: string; onKies?: (soort: "LOS" | "BOTW" | "SOTW") => void }) {
  return (
    <fieldset className="grid grid-cols-3 gap-3 sm:grid-cols-6">
      <legend className="sr-only">Soort event</legend>
      {TEGELS.map(([soort, label]) => {
        const klas = `${TEGEL} ${gekozen === soort ? "ring-merk" : "ring-transparent hover:ring-paneel-rand"}`;
        const binnen = <><SoortIcoon soort={soort} />{label}</>;
        if (onKies && (soort === "LOS" || soort === "BOTW" || soort === "SOTW")) {
          return (
            <label key={soort} className={klas}>
              <input type="radio" name="type" value={soort} checked={gekozen === soort} onChange={() => onKies(soort)} className="sr-only" />
              {binnen}
            </label>
          );
        }
        return (
          <Link key={soort} href={ELDERS[soort] ?? `/events/nieuw?soort=${soort}`} scroll={false}
            aria-current={gekozen === soort ? "true" : undefined} className={klas}>{binnen}</Link>
        );
      })}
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
