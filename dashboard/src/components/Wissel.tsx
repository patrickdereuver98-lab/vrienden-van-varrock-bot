"use client";

import { useState, type ReactNode } from "react";

/** Knoppenbalk om binnen een blok te wisselen; alle knoppen even breed. */
export function WisselBalk({ keuzes, actief, kies, label }: {
  keuzes: { label: string; teller?: number }[]; actief: number; kies: (i: number) => void; label: string;
}) {
  return (
    <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-xl bg-achtergrond p-1" role="group" aria-label={label}>
      {keuzes.map((k, i) => (
        <button key={k.label} type="button" aria-pressed={i === actief} onClick={() => kies(i)}
          className={`flex min-h-11 items-center justify-center gap-1.5 rounded-[0.5625rem] px-2 text-sm font-semibold transition sm:min-h-8 ${
            i === actief ? "bg-paneel text-tekst shadow-vlak" : "text-tekst-2 hover:text-tekst"}`}>
          {k.label}
          {!!k.teller && <span className="rounded-full bg-goud px-1.5 text-xs font-bold leading-[1.125rem] text-tekst">{k.teller}<span className="sr-only"> open</span></span>}
        </button>
      ))}
    </div>
  );
}

/** Meerdere onderdelen op dezelfde plek. De verborgen onderdelen houden hun invoer. */
export function Wissel({ delen, label }: { delen: { label: string; teller?: number; inhoud: ReactNode }[]; label: string }) {
  const [keuze, setKeuze] = useState(0);
  const actief = keuze < delen.length ? keuze : 0;
  return (
    <div className="flex min-h-full flex-col gap-4 p-4">
      <WisselBalk keuzes={delen} actief={actief} kies={setKeuze} label={label} />
      {delen.map((d, i) => (
        <div key={d.label} hidden={i !== actief} className={i === actief ? "flex flex-1 flex-col" : undefined}>{d.inhoud}</div>
      ))}
    </div>
  );
}
