"use client";

import { Bot, CalendarDays, Gauge, LogOut, Megaphone, Users, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import logo from "@/components/logo.webp";
import { MenuTeller, useMenu } from "@/components/MenuContext";
import { NieuwMenu } from "@/components/NieuwMenu";
import { ZoekKnop, Zoekpalet } from "@/components/Zoekpalet";
import { SnelLink } from "@/components/SnelLink";
import { sectieTeller, type Sectie } from "@/lib/domein/menu";

const ICOON: Record<Sectie["sleutel"], LucideIcon> = {
  overzicht: Gauge, events: CalendarDays, leden: Users, berichten: Megaphone, bot: Bot,
};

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
        className="grid size-10 place-items-center rounded-full bg-white/15 text-sm font-bold uppercase text-white hover:bg-white/25">
        {naam.replace(/[^a-z0-9]/gi, "").slice(0, 1) || "?"}
      </button>
      {open && (
        <div id={id} className="absolute right-0 z-50 mt-2 w-64 rounded-xl border border-paneel-rand bg-paneel p-3 shadow-xl">
          <div className="text-hulp text-tekst-3">Ingelogd als</div>
          <div className="truncate text-sm font-medium text-tekst" title={naam}>{naam}</div>
          <div className="mb-3 text-hulp text-tekst-3">{rol}</div>
          <div className="border-t border-paneel-rand pt-2">{uitloggen}</div>
        </div>
      )}
    </div>
  );
}

export function UitlogKnop() {
  return (
    <button className="flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-sm text-tekst-2 hover:bg-tekst/5 hover:text-tekst">
      <LogOut aria-hidden className="size-4" /> Uitloggen
    </button>
  );
}

/**
 * Navigatie bovenin, op elk scherm. Mobile first:
 * - telefoon: kopregel (logo, waar je bent, zoeken, nieuw, account) en daaronder vijf onderdelen als
 *   vaste balk die blijft staan bij scrollen;
 * - vanaf tabletbreedte: één balk met logo, onderdelen, zoeken, nieuw en account.
 * De tabbladen van het onderdeel staan in de kop van de pagina (PaginaKop).
 */
export function Navigatie({ eigenaar, naam, rol, uitloggen }: {
  eigenaar: boolean; naam: string; rol: string; uitloggen: React.ReactNode;
}) {
  const { secties, huidig } = useMenu();
  const router = useRouter();

  // Eén keer na het openen, als de browser niets te doen heeft: de hoofdonderdelen alvast ophalen. Zo is ook op
  // een telefoon (geen muis om mee aan te wijzen) de eerste tik meteen raak. Niet bij databesparing.
  useEffect(() => {
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    const haal = () => secties.filter((s) => s !== huidig).forEach((s) => router.prefetch(s.href, { kind: "full" }));
    if (!("requestIdleCallback" in window)) { const t = setTimeout(haal, 1500); return () => clearTimeout(t); }
    const id = window.requestIdleCallback(haal, { timeout: 3000 });
    return () => window.cancelIdleCallback(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- bewust alleen bij het openen
  }, []);

  return (
    <>
      <Zoekpalet eigenaar={eigenaar} />

      <header className="op-kop z-40 bg-schild text-white md:sticky md:top-0">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 md:h-16 lg:px-10">
          <SnelLink href="/" className="flex min-h-10 min-w-10 shrink-0 items-center gap-2.5 rounded-lg" aria-label="Vrienden van Varrock, naar het overzicht">
            <Image src={logo} alt="" className="h-8 w-auto md:h-9" priority unoptimized />
            <span className="breed hidden text-sm xl:block">Vrienden van Varrock</span>
          </SnelLink>
          <span aria-hidden className="breed text-lg md:hidden">{huidig.label}</span>
          <nav aria-label="Hoofdmenu" className="ml-2 hidden md:block lg:ml-5">
            <ul className="flex items-center">
              {secties.map((s) => {
                const actief = s === huidig;
                return (
                  <li key={s.sleutel}>
                    <SnelLink href={s.href} aria-current={actief ? "page" : undefined}
                      className={`relative flex h-16 items-center gap-2 px-2.5 text-[0.9375rem] font-medium transition lg:px-3.5 ${
                        actief ? "text-white" : "text-kop-tekst hover:text-white"}`}>
                      {s.label}
                      <MenuTeller tel={(t) => sectieTeller(s, t)} />
                      {actief && <span aria-hidden className="absolute inset-x-2.5 bottom-0 h-1 rounded-t bg-goud lg:inset-x-3.5" />}
                    </SnelLink>
                  </li>
                );
              })}
            </ul>
          </nav>
          <div className="ml-auto flex items-center gap-1.5 lg:gap-2.5">
            <div className="xl:hidden"><ZoekKnop compact /></div>
            <div className="hidden xl:block"><ZoekKnop /></div>
            <div className="lg:hidden"><NieuwMenu compact /></div>
            <div className="hidden lg:block"><NieuwMenu /></div>
            <Account naam={naam} rol={rol} uitloggen={uitloggen} />
          </div>
        </div>
      </header>

      {/* Telefoon: de vijf onderdelen als vaste balk bovenin, als knoppen in één rij. */}
      <nav aria-label="Hoofdmenu" className="op-kop sticky top-0 z-30 bg-schild px-2 text-white md:hidden">
        <ul className="mx-auto grid max-w-md grid-cols-5">
          {secties.map((s) => {
            const Icoon = ICOON[s.sleutel];
            const actief = s === huidig;
            return (
              <li key={s.sleutel}>
                <SnelLink href={s.href} aria-current={actief ? "page" : undefined}
                  className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-xs transition ${
                    actief ? "font-semibold text-white" : "text-kop-tekst"}`}>
                  <span className="relative">
                    <Icoon aria-hidden className="size-5" />
                    <span className="absolute -right-3 -top-1.5 flex"><MenuTeller tel={(t) => sectieTeller(s, t)} klein /></span>
                  </span>
                  {s.label}
                  {actief && <span aria-hidden className="absolute inset-x-1 bottom-0 h-1 rounded-t bg-goud" />}
                </SnelLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
