"use client";

import { Bot, CalendarDays, Gauge, LogOut, Megaphone, Users, type LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { NieuwMenu } from "@/components/NieuwMenu";
import { ZoekKnop, Zoekpalet } from "@/components/Zoekpalet";
import { actieveSectie, menuVoor, sectieTeller, type Sectie, type Teller } from "@/lib/domein/menu";

const ICOON: Record<Sectie["sleutel"], LucideIcon> = {
  overzicht: Gauge, events: CalendarDays, leden: Users, berichten: Megaphone, bot: Bot,
};

/** Bolletje met het aantal open dingen. */
function Teller({ aantal, klein = false }: { aantal: number; klein?: boolean }) {
  if (!aantal) return null;
  return (
    <span className={`rounded-full bg-goud text-center font-semibold leading-4 text-black ${klein ? "min-w-4 px-1 text-[0.625rem]" : "px-1.5 text-xs"}`}>
      {aantal > 99 ? "99+" : aantal}<span className="sr-only"> open</span>
    </span>
  );
}

/** Rond knopje met je beginletter; klik voor wie je bent en uitloggen. */
function Account({ naam, rol, uitloggen }: { naam: string; rol: string; uitloggen: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const kader = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const toets = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const klik = (e: MouseEvent) => { if (!kader.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", toets);
    window.addEventListener("mousedown", klik);
    return () => { window.removeEventListener("keydown", toets); window.removeEventListener("mousedown", klik); };
  }, [open]);
  return (
    <div ref={kader} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id}
        aria-label={`Account: ${naam}`} title={naam}
        className="grid size-10 place-items-center rounded-full border border-goud/30 bg-black/20 text-sm font-semibold uppercase text-goud-licht hover:border-goud">
        {naam.replace(/[^a-z0-9]/gi, "").slice(0, 1) || "?"}
      </button>
      {open && (
        <div id={id} className="absolute right-0 z-50 mt-2 w-64 rounded-xl border border-paneel-rand bg-paneel-hoog p-3 shadow-xl">
          <div className="text-hulp text-tekst-3">Ingelogd als</div>
          <div className="truncate text-sm text-white" title={naam}>{naam}</div>
          <div className="mb-3 text-hulp text-tekst-3">{rol}</div>
          <div className="border-t border-paneel-rand pt-2">{uitloggen}</div>
        </div>
      )}
    </div>
  );
}

export function UitlogKnop() {
  return (
    <button className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-tekst-2 hover:bg-white/5 hover:text-white">
      <LogOut aria-hidden className="size-4" /> Uitloggen
    </button>
  );
}

/**
 * Navigatie bovenin, op elk scherm. Mobile first:
 * - telefoon: kopregel (logo, zoeken, nieuw, account), daaronder vijf onderdelen als vaste balk
 *   die blijft staan bij scrollen, en de tabbladen van het onderdeel (horizontaal te vegen);
 * - vanaf tabletbreedte: één balk met logo, onderdelen, zoeken, nieuw en account; de tabbladen eronder.
 */
export function Navigatie({ admin, eigenaar, tellers, naam, rol, uitloggen }: {
  admin: boolean; eigenaar: boolean; tellers: Partial<Record<Teller, number>>;
  naam: string; rol: string; uitloggen: React.ReactNode;
}) {
  const pad = usePathname();
  const tab = useSearchParams().get("tab");
  const secties = menuVoor({ admin, eigenaar });
  const huidig = actieveSectie(secties, pad);
  const tabRij = useRef<HTMLUListElement>(null);

  // Op een telefoon past niet elk tabblad op het scherm: schuif het actieve tabblad in beeld.
  useEffect(() => {
    const rij = tabRij.current;
    const actief = rij?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rij || !actief) return;
    const rechts = actief.offsetLeft + actief.offsetWidth;
    if (actief.offsetLeft < rij.scrollLeft || rechts > rij.scrollLeft + rij.clientWidth) {
      rij.scrollLeft = actief.offsetLeft - (rij.clientWidth - actief.offsetWidth) / 2;
    }
  }, [pad, tab]);

  const logo = (
    <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-lg" aria-label="Vrienden van Varrock, naar het overzicht">
      <Image src="/logo.png" alt="" width={138} height={160} className="h-8 w-auto" priority />
      <span className="leading-tight md:hidden xl:block">
        <span className="block text-sm font-semibold text-white">Vrienden van Varrock</span>
        <span className="block text-xs text-goud-licht/80">Bot-beheer</span>
      </span>
    </Link>
  );

  return (
    <>
      <Zoekpalet eigenaar={eigenaar} />

      {/* Kopregel. Vanaf tabletbreedte staan de onderdelen erin en blijft hij bovenin staan. */}
      <header className="z-40 border-b border-goud/20 bg-gradient-to-b from-schild to-schild-donker md:sticky md:top-0">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-10">
          {logo}
          <nav aria-label="Hoofdmenu" className="ml-3 hidden md:block lg:ml-6">
            <ul className="flex items-center gap-0.5">
              {secties.map((s) => {
                const Icoon = ICOON[s.sleutel];
                const actief = s === huidig;
                const aantal = sectieTeller(s, tellers);
                return (
                  <li key={s.sleutel}>
                    <Link href={s.href} aria-current={actief ? "page" : undefined}
                      className={`flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm transition lg:px-3 ${
                        actief ? "bg-black/30 font-medium text-white ring-1 ring-inset ring-goud/30" : "text-tekst-2 hover:bg-black/20 hover:text-white"}`}>
                      <Icoon aria-hidden className={`size-4 shrink-0 ${actief ? "text-goud" : ""}`} />
                      {s.label}
                      <Teller aantal={aantal} klein />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <div className="xl:hidden"><ZoekKnop compact /></div>
            <div className="hidden xl:block"><ZoekKnop /></div>
            <div className="lg:hidden"><NieuwMenu compact /></div>
            <div className="hidden lg:block"><NieuwMenu /></div>
            <Account naam={naam} rol={rol} uitloggen={uitloggen} />
          </div>
        </div>
      </header>

      {/* Telefoon: de vijf onderdelen als vaste balk bovenin, als knoppen in één rij. */}
      <nav aria-label="Hoofdmenu" className="sticky top-0 z-30 border-b border-paneel-rand bg-paneel/95 px-2 py-1.5 backdrop-blur md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {secties.map((s) => {
            const Icoon = ICOON[s.sleutel];
            const actief = s === huidig;
            const aantal = sectieTeller(s, tellers);
            return (
              <li key={s.sleutel}>
                <Link href={s.href} aria-current={actief ? "page" : undefined}
                  className={`flex h-12 flex-col items-center justify-center gap-0.5 rounded-lg text-[0.6875rem] transition ${
                    actief ? "bg-white/[0.06] font-medium text-white" : "text-tekst-2 hover:text-white"}`}>
                  <span className="relative">
                    <Icoon aria-hidden className={`size-5 ${actief ? "text-goud" : ""}`} />
                    {aantal > 0 && (
                      <span className="absolute -right-2.5 -top-1.5 min-w-4 rounded-full bg-goud px-1 text-center text-[0.625rem] font-semibold leading-4 text-black">
                        {aantal > 99 ? "99+" : aantal}<span className="sr-only"> open</span>
                      </span>
                    )}
                  </span>
                  {s.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Tabbladen van het onderdeel. */}
      {huidig.items.length > 1 && (
        <nav aria-label={`Onderdelen van ${huidig.label}`}
          className="z-30 border-b border-paneel-rand bg-paneel md:sticky md:top-14">
          <ul ref={tabRij} className="relative mx-auto flex max-w-7xl gap-1 overflow-x-auto px-2 sm:px-4 lg:px-8 [scrollbar-width:none]">
            {huidig.items.map((i) => {
              const actief = i.actief(pad, tab);
              const aantal = i.teller ? tellers[i.teller] ?? 0 : 0;
              return (
                <li key={i.href} className="shrink-0">
                  <Link href={i.href} aria-current={actief ? "page" : undefined}
                    className={`relative flex min-h-11 items-center gap-2 whitespace-nowrap px-3 text-sm transition ${actief ? "font-medium text-white" : "text-tekst-2 hover:text-white"}`}>
                    {i.label}
                    {aantal > 0 && (
                      <span className="rounded-full bg-goud/15 px-1.5 text-xs font-semibold text-goud-licht">
                        {aantal}<span className="sr-only"> open</span>
                      </span>
                    )}
                    {actief && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-goud" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      )}
    </>
  );
}
