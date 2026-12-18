"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type Item = { href: string; label: string; icoon: string };

// Gegroepeerd naar waar je voor komt: de clan (dagelijks), de bot (af en toe), beheer (admins).
const GROEPEN: { titel: string; items: Item[] }[] = [
  {
    titel: "Clan",
    items: [
      { href: "/", label: "Overzicht", icoon: "🏠" },
      { href: "/leden", label: "Leden", icoon: "👥" },
      { href: "/events", label: "Events", icoon: "📅" },
      { href: "/winnaars", label: "Winnaars", icoon: "🏆" },
      { href: "/berichten", label: "Berichten & polls", icoon: "📣" },
    ],
  },
  {
    titel: "Bot",
    items: [
      { href: "/teksten", label: "Teksten", icoon: "✏️" },
      { href: "/instellingen", label: "Instellingen", icoon: "⚙️" },
      { href: "/verbindingen", label: "Verbindingen & taken", icoon: "🔌" },
      { href: "/logboek", label: "Logboek", icoon: "📜" },
    ],
  },
];

const GEBRUIKERS: Item = { href: "/gebruikers", label: "Gebruikers", icoon: "🔑" };

export function Navigatie({ admin, wachtend }: { admin: boolean; wachtend: number }) {
  const pad = usePathname();
  const [open, setOpen] = useState(false);
  // Sluit het menu zodra je naar een andere pagina gaat (state bijwerken tijdens render, zonder effect).
  const [vorigPad, setVorigPad] = useState(pad);
  if (pad !== vorigPad) { setVorigPad(pad); setOpen(false); }

  const groepen = admin ? [...GROEPEN, { titel: "Beheer", items: [GEBRUIKERS] }] : GROEPEN;
  const items = groepen.flatMap((g) => g.items);
  const huidig = items.find((i) => (i.href === "/" ? pad === "/" : pad.startsWith(i.href)));
  return (
    <>
      {/* Telefoon: één knop met de huidige pagina; het menu klapt uit als raster. */}
      <button
        type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="hoofdmenu"
        className="flex w-full items-center justify-between rounded-md border border-paneel-rand px-3 py-2.5 text-sm text-white lg:hidden"
      >
        <span className="flex items-center gap-2">
          <span aria-hidden>{huidig?.icoon ?? "☰"}</span>{huidig?.label ?? "Menu"}
          {admin && wachtend > 0 && !open && (
            <span className="rounded-full bg-goud px-1.5 text-xs font-semibold text-black">{wachtend}</span>
          )}
        </span>
        <span className="text-slate-400">{open ? "Sluiten ✕" : "Menu ☰"}</span>
      </button>
      <nav id="hoofdmenu" className={`${open ? "flex" : "hidden"} flex-col gap-3 lg:flex lg:gap-5`}>
        {groepen.map((groep) => (
          <div key={groep.titel}>
            <div className="mb-1 px-3 text-[0.7rem] font-semibold uppercase tracking-wider text-slate-500">{groep.titel}</div>
            <div className="grid grid-cols-2 gap-1 lg:flex lg:flex-col">
              {groep.items.map((item) => {
                const actief = item === huidig;
                return (
                  <Link
                    key={item.href} href={item.href} aria-current={actief ? "page" : undefined}
                    className={`flex min-h-10 items-center gap-2 rounded-md px-3 py-2 text-sm transition ${
                      actief ? "bg-goud/15 font-medium text-goud-licht" : "text-slate-300 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    <span aria-hidden>{item.icoon}</span>
                    <span className="leading-tight">{item.label}</span>
                    {item === GEBRUIKERS && wachtend > 0 && (
                      <span className="ml-auto rounded-full bg-goud px-1.5 text-xs font-semibold text-black" title="Openstaande aanvragen">
                        {wachtend}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>
    </>
  );
}
