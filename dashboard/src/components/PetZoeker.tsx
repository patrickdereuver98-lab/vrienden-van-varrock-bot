"use client";

import { Search } from "lucide-react";
import { useState } from "react";

import { Knop } from "@/components/ActieFormulier";
import { aanvulling } from "@/lib/domein/onderwerp";
import { bestandVoor, icoonUrl } from "@/lib/domein/wiki";
import { zoekPets } from "@/lib/domein/wiel";

/** Zoekbalk voor een pet, zoals de andere zoekbalken: typen, Tab vult aan, kiezen uit de lijst. */
export function PetZoeker({ pets, label }: { pets: string[]; label: string }) {
  const [zoek, setZoek] = useState("");
  const [actief, setActief] = useState(0);
  const [open, setOpen] = useState(false);
  const gekozen = pets.find((p) => p.toLowerCase() === zoek.trim().toLowerCase());
  const treffers = open && !gekozen ? zoekPets(pets, zoek) : [];
  const rest = gekozen ? "" : aanvulling(zoek, treffers);
  const kies = (naam: string) => { setZoek(naam); setActief(0); setOpen(false); };

  return (
    <div className="flex min-w-0 flex-1 items-start gap-2">
      <input type="hidden" name="pet" value={gekozen ?? ""} />
      <div className="relative min-w-0 flex-1" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
        {rest && (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre border border-transparent pl-9 text-[length:inherit]">
            <span className="invisible">{zoek}</span><span className="text-tekst-3">{rest}</span>
          </div>
        )}
        <input type="search" aria-label={label} placeholder="Zoek een pet" autoComplete="off" className="veld !pl-9" value={zoek}
          onFocus={() => setOpen(true)} onChange={(e) => { setZoek(e.target.value); setActief(0); setOpen(true); }}
          onKeyDown={(e) => {
            const eind = e.currentTarget.selectionStart === null || e.currentTarget.selectionStart === zoek.length;
            if (rest && !e.shiftKey && (e.key === "Tab" || (e.key === "ArrowRight" && eind))) { e.preventDefault(); setZoek(zoek + rest); }
            if (e.key === "ArrowDown") { e.preventDefault(); setActief((a) => Math.min(a + 1, treffers.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActief((a) => Math.max(a - 1, 0)); }
            if (e.key === "Escape") setOpen(false);
            // Enter kiest eerst; pas met een gekozen pet verstuurt hij het formulier.
            if (e.key === "Enter" && !gekozen) { e.preventDefault(); if (treffers[actief]) kies(treffers[actief]); }
          }} />
        {treffers.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-lg border border-paneel-rand bg-paneel p-1 shadow-xl">
            {treffers.map((naam, i) => (
              <li key={naam}>
                <button type="button" onClick={() => kies(naam)}
                  className={`flex min-h-10 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-tekst/5 ${i === actief ? "bg-tekst/5" : ""}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- klein wiki-icoon */}
                  <img src={icoonUrl(bestandVoor(naam))!} alt="" loading="lazy" className="size-6 shrink-0 object-contain" />
                  <span className="min-w-0 truncate">{naam}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Knop variant="secundair" uit={!gekozen}>Zet erop</Knop>
    </div>
  );
}
