"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useMemo, useSyncExternalStore } from "react";

import { KOLOMMEN, leesIndeling, STANDAARD, verplaats, type Indeling, type KolomId } from "@/lib/domein/kolommen";

const SLEUTEL = "vvv-leden-kolommen";
const luisteraars = new Set<() => void>();
const abonneer = (f: () => void) => { luisteraars.add(f); return () => { luisteraars.delete(f); }; };
let geheugen: string | null = null;
const lees = () => {
  try { return window.localStorage.getItem(SLEUTEL) ?? geheugen; } catch { return geheugen; }
};
function bewaar(indeling: Indeling) {
  geheugen = JSON.stringify(indeling);
  try { window.localStorage.setItem(SLEUTEL, geheugen); } catch { /* privémodus: alleen voor nu */ }
  luisteraars.forEach((f) => f());
}

/** De indeling van deze browser; op de server en bij het eerste tekenen de standaard. */
export function useIndeling(): [Indeling, (i: Indeling) => void] {
  const tekst = useSyncExternalStore(abonneer, lees, () => null);
  return [useMemo(() => leesIndeling(tekst), [tekst]), bewaar];
}

/** Menu "Kolommen": aan- en uitzetten en de volgorde, ook zonder te slepen. */
export function KolomKeuze({ indeling, onKies }: { indeling: Indeling; onKies: (i: Indeling, verborgen?: KolomId) => void }) {
  const { volgorde, verborgen } = indeling;
  const pijl = "rounded p-1.5 text-tekst-3 hover:text-merk disabled:opacity-30";
  return (
    <details className="relative max-sm:hidden">
      <summary className="cursor-pointer text-tekst-2 hover:text-merk">Kolommen</summary>
      <div className="absolute right-0 z-20 mt-2 w-64 rounded-xl border border-paneel-rand bg-paneel-hoog p-3 shadow-2xl">
        <ul>
          {volgorde.map((k, i) => (
            <li key={k} className="flex min-h-9 items-center gap-2">
              <label className="flex flex-1 items-center gap-2 text-tekst">
                <input type="checkbox" className="size-4 accent-merk" checked={!verborgen.includes(k)} disabled={k === "rsn"}
                  onChange={(e) => onKies({ ...indeling, verborgen: e.target.checked ? verborgen.filter((v) => v !== k) : [...verborgen, k] },
                    e.target.checked ? undefined : k)} />
                {KOLOMMEN[k]}
              </label>
              {k !== "rsn" && (
                <>
                  <button type="button" className={pijl} disabled={i <= 1} aria-label={`${KOLOMMEN[k]} naar voren`}
                    onClick={() => onKies({ ...indeling, volgorde: verplaats(volgorde, k, volgorde[i - 1]) })}><ArrowUp aria-hidden className="size-4" /></button>
                  <button type="button" className={pijl} disabled={i === volgorde.length - 1} aria-label={`${KOLOMMEN[k]} naar achteren`}
                    onClick={() => onKies({ ...indeling, volgorde: verplaats(volgorde, k, volgorde[i + 1]) })}><ArrowDown aria-hidden className="size-4" /></button>
                </>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-hulp text-tekst-3">Sleep een kolomkop om te verplaatsen, of de rand ervan om de breedte te veranderen.</p>
        <button type="button" onClick={() => onKies(STANDAARD)} className="mt-2 text-merk hover:underline">Standaardindeling</button>
      </div>
    </details>
  );
}
