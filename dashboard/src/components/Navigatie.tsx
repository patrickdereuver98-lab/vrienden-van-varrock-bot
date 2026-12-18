"use client";

import {
  CalendarDays, ChevronsUp, Gauge, Grid3x3, KeyRound, Megaphone, Menu, MessageSquareText, Plug, ScrollText, Settings, Trophy, Users, X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type Item = { href: string; label: string; icoon: LucideIcon };

const GROEPEN: { titel: string; items: Item[]; alleenAdmin?: boolean }[] = [
  {
    titel: "Clan",
    items: [
      { href: "/", label: "Overzicht", icoon: Gauge },
      { href: "/leden", label: "Leden", icoon: Users },
      { href: "/rankups", label: "Rank-ups", icoon: ChevronsUp },
      { href: "/events", label: "Events", icoon: CalendarDays },
      { href: "/winnaars", label: "Winnaars", icoon: Trophy },
      { href: "/berichten", label: "Berichten & polls", icoon: Megaphone },
      { href: "/bingo", label: "PvM-bingo", icoon: Grid3x3 },
    ],
  },
  {
    titel: "Bot",
    items: [
      { href: "/teksten", label: "Teksten", icoon: MessageSquareText },
      { href: "/instellingen", label: "Instellingen", icoon: Settings },
      { href: "/verbindingen", label: "Verbindingen & taken", icoon: Plug },
      { href: "/logboek", label: "Logboek", icoon: ScrollText },
    ],
  },
  { titel: "Beheer", alleenAdmin: true, items: [{ href: "/gebruikers", label: "Gebruikers", icoon: KeyRound }] },
];

function isActief(pad: string, href: string) {
  return href === "/" ? pad === "/" : pad === href || pad.startsWith(`${href}/`);
}

function Lijst({ admin, wachtend, pad, opKies }: { admin: boolean; wachtend: number; pad: string; opKies?: () => void }) {
  return (
    <div className="flex flex-col gap-6">
      {GROEPEN.filter((g) => admin || !g.alleenAdmin).map((groep) => (
        <div key={groep.titel}>
          <div className="mb-2 px-3 text-xs font-medium text-tekst-3">{groep.titel}</div>
          <ul className="flex flex-col gap-0.5">
            {groep.items.map(({ href, label, icoon: Icoon }) => {
              const actief = isActief(pad, href);
              return (
                <li key={href}>
                  <Link
                    href={href} aria-current={actief ? "page" : undefined} onClick={opKies}
                    className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                      actief ? "bg-white/[0.06] font-medium text-white" : "text-tekst-2 hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    {actief && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-goud" />}
                    <Icoon aria-hidden className={`size-4 shrink-0 ${actief ? "text-goud" : "text-tekst-3 group-hover:text-tekst-2"}`} />
                    {label}
                    {href === "/gebruikers" && wachtend > 0 && (
                      <span className="ml-auto rounded-full bg-goud px-1.5 text-xs font-semibold text-black">
                        {wachtend}<span className="sr-only"> openstaande aanvragen</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/** Zijbalk op desktop, uitklapmenu op mobiel. */
export function Navigatie({ admin, wachtend, kop, voet }: {
  admin: boolean; wachtend: number; kop: React.ReactNode; voet: React.ReactNode;
}) {
  const pad = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="flex items-center justify-between border-b border-goud/20 bg-gradient-to-b from-schild to-schild-donker px-4 py-3 lg:hidden">
        {kop}
        <button
          type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobiel-menu"
          className="relative grid size-11 place-items-center rounded-lg text-tekst hover:bg-white/10 hover:text-white"
        >
          {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          <span className="sr-only">{open ? "Menu sluiten" : "Menu openen"}</span>
          {!open && wachtend > 0 && admin && <span aria-hidden className="absolute right-1 top-1 size-2 rounded-full bg-goud" />}
        </button>
      </div>
      {open && (
        <nav id="mobiel-menu" aria-label="Hoofdmenu" className="border-b border-paneel-rand bg-paneel px-3 pb-4 pt-3 lg:hidden">
          <Lijst admin={admin} wachtend={wachtend} pad={pad} opKies={() => setOpen(false)} />
          <div className="mt-6 border-t border-paneel-rand px-3 pt-4">{voet}</div>
        </nav>
      )}

      <aside className="hidden border-r border-paneel-rand bg-paneel lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="mb-4 border-b border-goud/20 bg-gradient-to-b from-schild to-schild-donker px-5 pb-5 pt-5">{kop}</div>
        <nav aria-label="Hoofdmenu" className="flex-1 overflow-y-auto px-3">
          <Lijst admin={admin} wachtend={wachtend} pad={pad} />
        </nav>
        <div className="border-t border-paneel-rand px-5 py-4">{voet}</div>
      </aside>
    </>
  );
}
