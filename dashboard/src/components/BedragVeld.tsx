"use client";

import { useEffect, useRef, useState } from "react";

import { leesBedrag } from "@/lib/domein/clanpot";

/** Hoe het dashboard een getypt bedrag leest, voluit: zo zie je meteen of 500.000 ook echt 500.000 is. */
export function GelezenBedrag({ tekst }: { tekst: string }) {
  if (!tekst.trim()) return null;
  const bedrag = leesBedrag(tekst);
  return bedrag === null
    ? <span className="mt-1 block text-hulp text-let-op">Dit lees ik niet als bedrag.</span>
    : <span className="mt-1 block text-hulp tabular-nums text-tekst-3">= {bedrag.toLocaleString("nl-NL")} gp</span>;
}

/** Bedragveld met daaronder wat er gelezen wordt. */
export function BedragVeld({ label, naam, hint }: { label: string; naam: string; hint: string }) {
  const veld = useRef<HTMLInputElement>(null);
  const [tekst, setTekst] = useState("");
  useEffect(() => {
    const form = veld.current?.form;
    const leeg = () => setTekst("");
    form?.addEventListener("reset", leeg);
    return () => form?.removeEventListener("reset", leeg);
  }, []);
  return (
    <label className="block min-w-0">
      <span className="label">{label}</span>
      <input ref={veld} name={naam} placeholder={hint} required autoComplete="off" maxLength={80} className="veld w-full"
        onInput={(e) => setTekst(e.currentTarget.value)} />
      <GelezenBedrag tekst={tekst} />
    </label>
  );
}
