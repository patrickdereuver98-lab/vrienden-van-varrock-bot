"use client";

import {
  Activity, CalendarDays, ChevronsUp, Gauge, Grid3x3, KeyRound, Megaphone, Menu, MessageSquareText, ScrollText, Settings, Trophy,
  Users, X, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { NieuwMenu } from "@/components/NieuwMenu";
import { ZoekKnop, Zoekpalet } from "@/components/Zoekpalet";

type Item = { href: string; label: string; icoon: LucideIcon };
type Groep = { titel?: string; items: Item[]; alleenAdmin?: boolean };

/** Ingedeeld naar wat staff doet: de clan bijhouden, activiteiten draaien, de bot instellen. */
const GROEPEN: Groep[] = [
  { items: [{ href: "/", label: "Overzicht", icoon: Gauge }] },
  {
    titel: "Leden",
    items: [
      { href: "/leden", label: "Leden", icoon: Users },
      { href: "/rankups", label: "Rank-ups", icoon: ChevronsUp },
    ],
  },
  {
    titel: "Activiteiten",
    items: [
      { href: "/events", label: "Events", icoon: CalendarDays },
      { href: "/bingo", label: "PvM-bingo", icoon: Grid3x3 },
      { href: "/winnaars", label: "Winnaars en prijzen", icoon: Trophy },
      { href: "/berichten", label: "Berichten en polls", icoon: Megaphone },
    ],
  },
  {
    titel: "Bot",
    items: [
      { href: "/instellingen", label: "Instellingen", icoon: Settings },
      { href: "/teksten", label: "Teksten", icoon: MessageSquareText },
      { href: "/verbindingen", label: "Status", icoon: Activity },
      { href: "/logboek", label: "Logboek", icoon: ScrollText },
    ],
  },
  { titel: "Beheer", alleenAdmin: true, items: [{ href: "/gebruikers", label: "Gebruikers", icoon: KeyRound }] },
];

/** Onderbalk op een telefoon: de drie plekken waar staff het vaakst komt, plus de rest van het menu. */
const ONDERBALK: (Item & { groep?: string[] })[] = [
  { href: "/", label: "Overzicht", icoon: Gauge },
  { href: "/leden", label: "Leden", icoon: Users, groep: ["/leden", "/rankups"] },
  { href: "/events", label: "Activiteiten", icoon: CalendarDays, groep: ["/events", "/bingo", "/winnaars", "/berichten"] },
];

function isActief(pad: string, href: string) {
  return href === "/" ? pad === "/" : pad === href || pad.startsWith(`${href}/`);
}

/** Teller naast een menu-item: het aantal dingen dat op die pagina op je wacht. */
function Teller({ aantal }: { aantal: number }) {
  return (
    <span className="ml-auto rounded-full bg-goud px-1.5 text-xs font-semibold text-black">
      {aantal}<span className="sr-only"> open</span>
    </span>
  );
}

function Lijst({ admin, tellers, pad, opKies }: {
  admin: boolean; tellers: Record<string, number>; pad: string; opKies?: () => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      {GROEPEN.filter((g) => admin || !g.alleenAdmin).map((groep, i) => (
        <div key={groep.titel ?? i}>
          {groep.titel && <div className="mb-1.5 px-3 text-xs font-medium text-tekst-3">{groep.titel}</div>}
          <ul className="flex flex-col gap-0.5">
            {groep.items.map(({ href, label, icoon: Icoon }) => {
              const actief = isActief(pad, href);
              return (
                <li key={href}>
                  <Link
                    href={href} aria-current={actief ? "page" : undefined} onClick={opKies}
                    className={`group relative flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition lg:min-h-9 ${
                      actief ? "bg-white/[0.06] font-medium text-white" : "text-tekst-2 hover:bg-white/[0.04] hover:text-white"
                    }`}
                  >
                    {actief && <span aria-hidden className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-goud" />}
                    <Icoon aria-hidden className={`size-4 shrink-0 ${actief ? "text-goud" : "text-tekst-3 group-hover:text-tekst-2"}`} />
                    {label}
                    {!!tellers[href] && <Teller aantal={tellers[href]} />}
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

/** Zijbalk op desktop; op een telefoon een kopbalk, een onderbalk en een uitklapmenu. */
export function Navigatie({ admin, tellers, kop, voet }: {
  admin: boolean; tellers: Record<string, number>; kop: React.ReactNode; voet: React.ReactNode;
}) {
  const pad = usePathname();
  const [open, setOpen] = useState(false);
  const totaal = Object.values(tellers).reduce((s, n) => s + n, 0);

  // Esc sluit het menu, net als een dialoog.
  useEffect(() => {
    if (!open) return;
    const sluit = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", sluit);
    return () => window.removeEventListener("keydown", sluit);
  }, [open]);

  return (
    <>
      <Zoekpalet />
      <div className="flex items-center justify-between border-b border-goud/20 bg-gradient-to-b from-schild to-schild-donker px-4 py-2 lg:hidden">
        {kop}
        <div className="flex items-center gap-1">
          <ZoekKnop compact />
          <NieuwMenu compact />
        </div>
      </div>
      {open && (
        <nav id="mobiel-menu" aria-label="Hoofdmenu"
          className="fixed inset-x-0 bottom-16 top-0 z-40 overflow-y-auto border-b border-paneel-rand bg-paneel px-3 pb-6 pt-4 lg:hidden">
          <Lijst admin={admin} tellers={tellers} pad={pad} opKies={() => setOpen(false)} />
          <div className="mt-6 border-t border-paneel-rand px-3 pt-4">{voet}</div>
        </nav>
      )}
      <nav aria-label="Snelmenu"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-paneel-rand bg-paneel/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <ul className="grid grid-cols-4">
          {ONDERBALK.map(({ href, label, icoon: Icoon, groep }) => {
            const actief = !open && (groep ? groep.some((h) => isActief(pad, h)) : isActief(pad, href));
            const aantal = (groep ?? [href]).reduce((s, h) => s + (tellers[h] ?? 0), 0);
            return (
              <li key={href}>
                <Link href={href} aria-current={actief ? "page" : undefined} onClick={() => setOpen(false)}
                  className={`relative flex h-16 flex-col items-center justify-center gap-1 text-xs ${actief ? "text-goud-licht" : "text-tekst-2"}`}>
                  <Icoon aria-hidden className="size-5" />
                  {label}
                  {aantal > 0 && (
                    <span className="absolute right-[calc(50%-1.25rem)] top-2 min-w-4 rounded-full bg-goud px-1 text-center text-[0.625rem] font-semibold leading-4 text-black">
                      {aantal}<span className="sr-only"> open</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
          <li>
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobiel-menu"
              className={`relative flex h-16 w-full flex-col items-center justify-center gap-1 text-xs ${open ? "text-goud-licht" : "text-tekst-2"}`}>
              {open ? <X aria-hidden className="size-5" /> : <Menu aria-hidden className="size-5" />}
              {open ? "Sluiten" : "Meer"}
              {!open && totaal > 0 && <span aria-hidden className="absolute right-[calc(50%-1rem)] top-2.5 size-2 rounded-full bg-goud" />}
            </button>
          </li>
        </ul>
      </nav>

      <aside className="hidden border-r border-paneel-rand bg-paneel lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col">
        <div className="mb-4 border-b border-goud/20 bg-gradient-to-b from-schild to-schild-donker px-5 pb-5 pt-5">{kop}</div>
        <div className="mb-4 flex flex-col gap-2 px-3"><ZoekKnop /><NieuwMenu /></div>
        <nav aria-label="Hoofdmenu" className="flex-1 overflow-y-auto px-3 pb-4">
          <Lijst admin={admin} tellers={tellers} pad={pad} />
        </nav>
        <div className="border-t border-paneel-rand px-5 py-4">{voet}</div>
      </aside>
    </>
  );
}
