"use client";

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export type StapInhoud = { titel: string; inhoud: ReactNode };

/**
 * Haalt een veld in beeld dat in een andere stap of een dichtgeklapt blok zit, en doet daarna `klaar` (focus of
 * een melding). Een veld dat je niet ziet, kan de browser niet aanwijzen: dan lijkt de knop gewoon niets te doen.
 */
export function brengInBeeld(el: Element, klaar: () => void) {
  const stap = !!el.closest("[data-stap][hidden]");
  if (stap) el.dispatchEvent(new CustomEvent("toonstap", { bubbles: true }));
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  if (stap) requestAnimationFrame(klaar); else klaar();
}

/**
 * Een lang formulier in stappen. Alle stappen blijven in de pagina staan, dus wat je invulde gaat gewoon mee met
 * het formulier. `nu` telt vanaf 0; `vanaf` is het nummer van de eerste stap. `slot` staat alleen bij de laatste.
 */
export function Stappen({ stappen, nu, onNu, vanaf = 1, slot }: {
  stappen: StapInhoud[]; nu: number; onNu: (stap: number) => void; vanaf?: number; slot: ReactNode;
}) {
  const kader = useRef<HTMLDivElement>(null);
  const laatste = stappen.length - 1;
  const stapVan = (el: EventTarget | null) => {
    const deel = el instanceof Element ? el.closest<HTMLElement>("[data-stap]") : null;
    return deel ? Number(deel.dataset.stap) : -1;
  };

  // Klopt er iets niet in een andere stap (leeg verplicht veld, fout van de server), spring dan daarheen.
  useEffect(() => {
    const el = kader.current;
    if (!el) return;
    const spring = (e: Event) => { const stap = stapVan(e.target); if (stap >= 0) onNu(stap); };
    el.addEventListener("toonstap", spring);
    return () => el.removeEventListener("toonstap", spring);
  }, [onNu]);

  /** Verder mag pas als de stappen ervoor kloppen; terug mag altijd. */
  const ga = (doel: number) => {
    for (let i = nu; i < doel; i++) {
      const fout = kader.current?.querySelector(`[data-stap="${i}"]`)?.querySelectorAll<HTMLInputElement>("input, select, textarea");
      const eerste = [...(fout ?? [])].find((v) => !v.checkValidity());
      if (eerste) {
        onNu(i);
        requestAnimationFrame(() => brengInBeeld(eerste, () => eerste.reportValidity()));
        return;
      }
    }
    onNu(doel);
    requestAnimationFrame(() => {
      const kop = kader.current?.querySelector<HTMLElement>("[data-stapkop]");
      kop?.focus({ preventScroll: true });
      if (kop && kop.getBoundingClientRect().top < 80) kader.current?.scrollIntoView({ block: "start" });
    });
  };
  // Enter hoort bij "Volgende" zolang de knop om te versturen nog niet in beeld is.
  const opToets = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.defaultPrevented || nu === laatste || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    ga(nu + 1);
  };

  return (
    <div ref={kader} onKeyDown={opToets} className="scroll-mt-24">
      <nav aria-label="Stappen" className="mb-5 flex flex-wrap gap-2">
        {stappen.map((s, i) => (
          <button key={s.titel} type="button" onClick={() => ga(i)} aria-current={i === nu ? "step" : undefined}
            className={`flex min-h-11 items-center gap-2 rounded-full border py-1 pl-1.5 pr-3.5 text-sm sm:min-h-9 ${
              i === nu ? "border-merk bg-goud-zacht font-semibold text-merk" : "border-paneel-rand bg-paneel text-tekst-2 hover:text-tekst"}`}>
            <span aria-hidden className={`grid size-6 place-items-center rounded-full text-xs text-white ${i === nu ? "bg-merk" : "bg-tekst-3"}`}>{vanaf + i}</span>
            {s.titel}
          </button>
        ))}
      </nav>
      <h2 data-stapkop tabIndex={-1} className="sr-only">Stap {vanaf + nu}: {stappen[nu].titel}</h2>
      {stappen.map((s, i) => <div key={s.titel} data-stap={i} hidden={i !== nu}>{s.inhoud}</div>)}
      <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-paneel-rand pt-4">
        {nu > 0 && <button type="button" onClick={() => ga(nu - 1)} className="knop-secundair">Terug</button>}
        {nu < laatste
          ? <button type="button" onClick={() => ga(nu + 1)} className="knop-primair">Volgende: {stappen[nu + 1].titel.toLowerCase()}</button>
          : slot}
      </div>
    </div>
  );
}
