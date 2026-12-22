"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { tabTeller } from "@/lib/domein/menu";
import { useMenu } from "@/components/MenuContext";
import { SoortIcoon } from "@/components/SoortIcoon";
import { Teller } from "@/components/Teller";

/** Titel in de paginakop: het onderdeel met zijn tabbladen, of (met `terug`) de eigen titel van één ding. */
export function KopTitel({ titel, terug, feiten, soort }: {
  titel: string; terug?: { href: string; label: string }; feiten?: string; soort?: string;
}) {
  const { huidig, pad, tellers } = useMenu();
  const tab = useSearchParams().get("tab");
  const rij = useRef<HTMLUListElement>(null);

  // Op een telefoon past niet elk tabblad op het scherm: schuif het actieve tabblad in beeld.
  useEffect(() => {
    const actief = rij.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!rij.current || !actief) return;
    rij.current.scrollLeft = actief.offsetLeft - (rij.current.clientWidth - actief.offsetWidth) / 2;
  }, [pad, tab]);

  if (terug || huidig.items.length < 2) {
    return (
      <div className="min-w-0">
        {terug && (
          <Link href={terug.href} className="mb-1 inline-flex min-h-8 items-center gap-1.5 text-sm text-kop-tekst hover:text-white">
            <ArrowLeft aria-hidden className="size-4" /> {terug.label}
          </Link>
        )}
        <div className="flex items-center gap-3">
          {soort && <SoortIcoon soort={soort} />}
          <h1 className="breed text-2xl leading-8 md:text-[2rem] md:leading-9">{titel}</h1>
        </div>
        {feiten && <p className="mt-1.5 text-sm text-kop-tekst">{feiten}</p>}
      </div>
    );
  }
  return (
    <>
      <h1 className="breed sr-only text-[2rem] leading-9 md:not-sr-only">
        {huidig.label}{titel && titel !== huidig.label && <span className="sr-only">: {titel}</span>}
      </h1>
      <nav aria-label={`Onderdelen van ${huidig.label}`} className="min-w-0 max-w-full">
        <ul ref={rij} className="relative flex gap-1 overflow-x-auto rounded-xl bg-black/20 p-1 [scrollbar-width:none]">
          {huidig.items.map((i) => {
            const actief = i.actief(pad, tab);
            return (
              <li key={i.href} className="shrink-0">
                <Link href={i.href} aria-current={actief ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-2 whitespace-nowrap rounded-[0.5625rem] px-3 text-[0.9375rem] font-medium transition md:min-h-9 md:px-3.5 ${
                    actief ? "bg-white text-tekst" : "text-kop-tekst hover:text-white"}`}>
                  {i.label}
                  <Teller aantal={tabTeller(i, tellers)} />
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
