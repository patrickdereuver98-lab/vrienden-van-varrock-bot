"use client";

import { CalendarPlus, ChevronDown, Megaphone, Plus, Vote, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { SnelLink } from "@/components/SnelLink";

type Keuze = { href: string; label: string; uitleg: string; icoon: LucideIcon };

/** Alles wat je kunt aanmaken, vanaf elke pagina twee klikken weg. */
export const NIEUW: Keuze[] = [
  { href: "/events/nieuw", label: "Event", uitleg: "Los, BOTW, SOTW, drops of bingo", icoon: CalendarPlus },
  { href: "/berichten", label: "Bericht", uitleg: "Gemini schrijft, jij past aan", icoon: Megaphone },
  { href: "/events/nieuw?soort=STEM", label: "Stemming", uitleg: "Leden laten kiezen", icoon: Vote },
];

/** Knop "Nieuw" met een keuzelijst. `compact` = alleen een plusje (kopbalk op een telefoon). */
export function NieuwMenu({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const kader = useRef<HTMLDivElement>(null);
  const knop = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const toets = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); knop.current?.focus(); }
    };
    const klik = (e: MouseEvent) => { if (!kader.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", toets);
    window.addEventListener("mousedown", klik);
    return () => { window.removeEventListener("keydown", toets); window.removeEventListener("mousedown", klik); };
  }, [open]);

  return (
    <div ref={kader} className="relative">
      <button ref={knop} type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id}
        aria-label={compact ? "Nieuw aanmaken" : undefined}
        className={compact ? "grid size-10 place-items-center rounded-[0.625rem] bg-goud text-tekst" : "knop-goud gap-3"}>
        {compact ? <Plus aria-hidden className="size-5" /> : (
          <>
            <span className="flex items-center gap-2"><Plus aria-hidden className="size-4" /> Nieuw</span>
            <ChevronDown aria-hidden className={`size-4 transition ${open ? "rotate-180" : ""}`} />
          </>
        )}
      </button>
      {open && (
        <ul id={id} className={`absolute z-50 mt-2 w-72 overflow-hidden rounded-xl border border-paneel-rand bg-paneel p-1 shadow-xl right-0`}>
          {NIEUW.map(({ href, label, uitleg, icoon: Icoon }) => (
            <li key={href}>
              <SnelLink href={href} onClick={() => setOpen(false)}
                className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm text-tekst-2 hover:bg-tekst/5 focus-visible:bg-tekst/5">
                <Icoon aria-hidden className="size-4 shrink-0 text-merk" />
                <span className="min-w-0">
                  <span className="block font-medium text-tekst">{label}</span>
                  <span className="block truncate text-hulp text-tekst-3">{uitleg}</span>
                </span>
              </SnelLink>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
