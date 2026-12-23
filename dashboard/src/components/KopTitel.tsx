"use client";

import { ArrowLeft } from "lucide-react";
import { useSearchParams } from "next/navigation";

import { tabTeller } from "@/lib/domein/menu";
import { MenuTeller, useMenu } from "@/components/MenuContext";
import { SoortIcoon } from "@/components/SoortIcoon";
import { SnelLink } from "@/components/SnelLink";

/** Titel in de paginakop: het onderdeel met zijn tabbladen, of (met `terug`) de eigen titel van één ding. */
export function KopTitel({ titel, terug, feiten, soort }: {
  titel: string; terug?: { href: string; label: string }; feiten?: string; soort?: string;
}) {
  const { huidig, pad } = useMenu();
  const tab = useSearchParams().get("tab");

  if (terug || huidig.items.length < 2) {
    return (
      <div className="min-w-0">
        {terug && (
          <SnelLink href={terug.href} className="inline-flex min-h-10 items-center sm:mb-1 sm:min-h-8 gap-1.5 text-sm text-kop-tekst hover:text-white">
            <ArrowLeft aria-hidden className="size-4" /> {terug.label}
          </SnelLink>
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
        <ul className="relative flex flex-wrap gap-0.5 rounded-xl bg-black/20 p-1 sm:gap-1">
          {huidig.items.map((i) => {
            const actief = i.actief(pad, tab);
            return (
              <li key={i.href} className="shrink-0">
                <SnelLink href={i.href} aria-current={actief ? "page" : undefined}
                  className={`flex min-h-10 items-center gap-1 whitespace-nowrap rounded-[0.5625rem] px-2 text-sm font-medium transition sm:gap-2 sm:px-3 sm:text-[0.9375rem] md:min-h-9 md:px-3.5 ${
                    actief ? "bg-white text-tekst" : "text-kop-tekst hover:text-white"}`}>
                  {i.label}
                  <MenuTeller tel={(t) => tabTeller(i, t)} />
                </SnelLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
