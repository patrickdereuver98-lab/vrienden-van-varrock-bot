"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { haalWomWaarden } from "@/lib/acties-wom";

/** Haalt actuele EHB en EHP van de hele clan op bij Wise Old Man (twee verzoeken) en ververst de pagina. */
export function WomVernieuwKnop() {
  const router = useRouter();
  const [bezig, start] = useTransition();
  const [melding, setMelding] = useState<string | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="knop-secundair knop-klein" disabled={bezig} onClick={() => start(async () => {
        const res = await haalWomWaarden([]);
        setMelding(res.fout ?? (res.opgehaald ? "EHB en EHP bijgewerkt." : "EHB en EHP waren nog actueel (minder dan 6 uur oud)."));
        router.refresh();
      })}>
        {bezig ? <Loader2 aria-hidden className="size-4 animate-spin" /> : <RefreshCw aria-hidden className="size-4" />}
        EHB en EHP ophalen
      </button>
      {melding && <span role="status" className="text-hulp text-tekst-2">{melding}</span>}
    </div>
  );
}
