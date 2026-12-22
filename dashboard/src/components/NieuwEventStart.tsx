"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { SoortIcoon } from "@/components/SoortIcoon";
import { WikiZoeker } from "@/components/WikiZoeker";
import { Kaart } from "@/components/ui";
import { nieuwEventHref } from "@/lib/domein/onderwerp";

const KNOPPEN = [["BINGO", "Bingo"], ["STEM", "Stemming"], ["DROP", "Drop-event"], ["LOS", "Eigen event"]] as const;

/** Bovenaan Events: typ wat je gaat doen of kies een soort. */
export function NieuwEventStart() {
  const router = useRouter();
  return (
    <Kaart titel="Nieuw event">
      <WikiZoeker label="Wat gaan we doen?" onKies={(o) => router.push(nieuwEventHref(o))} />
      <div className="mt-4 flex flex-wrap gap-2">
        {KNOPPEN.map(([soort, naam]) => (
          <Link key={soort} href={`/events/nieuw?soort=${soort}`} className="knop-secundair"><SoortIcoon soort={soort} />{naam}</Link>
        ))}
      </div>
    </Kaart>
  );
}
