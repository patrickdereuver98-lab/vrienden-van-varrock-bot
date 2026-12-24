import type { ReactNode } from "react";

import { GetalVeld } from "@/components/GetalVeld";
import { SchuifRij } from "@/components/SchuifRij";
import { SnelLink } from "@/components/SnelLink";
import type { GetalInstelling } from "@/lib/domein/instellingen";

/** Instellingenpagina: onderwerpen links (op een telefoon bovenin), het gekozen onderwerp rechts. */
export function Onderwerpen({ items, actief, basis, children }: {
  items: { sleutel: string; label: string }[]; actief: string; basis: string; children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10">
      <nav aria-label="Onderwerpen" className="min-w-0">
        <SchuifRij className="overflow-x-auto [scrollbar-width:none]">
        <ul className="flex gap-1 md:flex-col">
          {items.map((i) => (
            <li key={i.sleutel} className="shrink-0">
              <SnelLink href={`${basis}?tab=${i.sleutel}`} scroll={false} aria-current={i.sleutel === actief ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-xl px-4 text-[0.9375rem] font-medium transition ${
                  i.sleutel === actief ? "bg-paneel text-tekst shadow-vlak" : "text-tekst-2 hover:text-tekst"}`}>
                {i.label}
              </SnelLink>
            </li>
          ))}
        </ul>
        </SchuifRij>
      </nav>
      <div className="min-w-0 space-y-8">{children}</div>
    </div>
  );
}

/** Kopje met een wit vlak vol instellingenrijen. */
export function Groep({ titel, uitleg, children }: { titel: string; uitleg?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-8 last-of-type:mb-0">
      <div className="rounded-2xl bg-paneel shadow-vlak">
        <div className="rounded-t-2xl border-b border-paneel-rand bg-kopstrook px-5 py-2.5">
          <h2 className="breed text-lg leading-6 text-tekst">{titel}</h2>
          {uitleg && <p className="mt-0.5 text-hulp text-tekst-2">{uitleg}</p>}
        </div>
        <div className="divide-y divide-paneel-rand/60 px-5">{children}</div>
      </div>
    </section>
  );
}

/** Eén instelling: naam en uitleg links, het veld rechts. */
export function Rij({ label, voor, uitleg, children }: { label: string; voor: string; uitleg?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 sm:flex-1">
        <label htmlFor={voor} className="text-sm font-medium text-tekst">{label}</label>
        {uitleg && <p id={`${voor}-uitleg`} className="text-hulp text-tekst-3">{uitleg}</p>}
      </div>
      <div className="w-full sm:w-72">{children}</div>
    </div>
  );
}

export function GetalRij({ instelling: g, waarde }: { instelling: GetalInstelling; waarde: unknown }) {
  return (
    <Rij label={g.label} voor={g.sleutel} uitleg={g.uitleg}>
      <GetalVeld naam={g.sleutel} waarde={waarde} min={g.min} max={g.max} standaard={g.standaard} beschrevenDoor={`${g.sleutel}-uitleg`} />
    </Rij>
  );
}
