"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { Keuzelijst } from "@/components/Keuzelijst";

export type Filter = {
  naam: string;
  label: string;
  opties: { waarde: string; label: string }[];
};

/** Eén filter als ronde knop; overal in het dashboard dezelfde. `leeg` is de tekst zonder keuze. */
export function FilterPil({ label, opties, waarde, onKies, leeg }: {
  label: string; opties: Filter["opties"]; waarde: string; onKies: (waarde: string) => void; leeg?: string;
}) {
  const gekozen = opties.find((o) => o.waarde === waarde);
  return (
    <label className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border py-1.5 pl-3.5 pr-2.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-merk ${
      gekozen ? "border-merk bg-goud-zacht text-merk" : "border-paneel-rand bg-achtergrond text-tekst hover:border-tekst-3 hover:text-tekst"}`}>
      <span className="whitespace-nowrap">
        {gekozen ? <><span className="opacity-70">{label}:</span> {gekozen.label}</> : leeg ?? label}
      </span>
      <svg aria-hidden viewBox="0 0 20 20" className="size-4 opacity-70">
        <path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      </svg>
      {/* Het echte menu ligt onzichtbaar over de knop: zo krijg je op telefoon de native keuzelijst. */}
      <Keuzelijst value={waarde} onChange={(e) => onKies(e.target.value)} aria-label={label}
        className="absolute inset-0 cursor-pointer appearance-none opacity-0">
        <option value="">{leeg ?? "Alle"}</option>
        {opties.map((o) => <option key={o.waarde} value={o.waarde}>{o.label}</option>)}
      </Keuzelijst>
    </label>
  );
}

/**
 * Filterbalk: zoekveld dat filtert terwijl je typt, plus een keuzemenu per filter.
 * Alles staat in de URL (?q=…&status=…), zodat een gefilterde lijst te delen en te bookmarken is.
 */
export function Zoekbalk({ placeholder, filters = [], waarden, aantal, totaal, eenheid }: {
  placeholder: string;
  filters?: Filter[];
  waarden: Record<string, string>;
  aantal: number;
  totaal?: number;
  eenheid: string;
}) {
  const router = useRouter();
  const pad = usePathname();
  const [bezig, start] = useTransition();
  const [tekst, setTekst] = useState(waarden.q ?? "");
  const overslaan = useRef(false); // "wissen" stuurt zelf al een nieuwe URL

  const ga = (wijziging: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...waarden, q: tekst.trim(), ...wijziging })) if (v && k !== "bewerk") p.set(k, v);
    const qs = p.toString();
    start(() => router.replace(qs ? `${pad}?${qs}` : pad, { scroll: false }));
  };

  // Zoeken terwijl je typt, met een korte pauze zodat niet elke toetsaanslag een verzoek wordt.
  useEffect(() => {
    if (overslaan.current) { overslaan.current = false; return; }
    // Staat de tekst al in de link (eerste render, ook de dubbele van React in dev), dan niets doen:
    // anders valt bv. een open ledenkaart (?lid=) weg.
    if (tekst.trim() === (waarden.q ?? "").trim()) return;
    const t = setTimeout(() => ga({ q: tekst.trim() }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tekst]);

  const actief = filters.filter((f) => waarden[f.naam]);
  const ietsActief = Boolean(tekst.trim() || actief.length);

  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative min-w-0 sm:w-80 sm:flex-none">
          <svg aria-hidden viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3">
            <circle cx="9" cy="9" r="6" /><path d="m14 14 4 4" strokeLinecap="round" />
          </svg>
          <input type="search" value={tekst} onChange={(e) => setTekst(e.target.value)} placeholder={placeholder}
            aria-label="Zoeken" autoComplete="off" enterKeyHint="search"
            className="veld pl-9 [&::-webkit-search-cancel-button]:hidden" />
          {tekst && (
            <button type="button" onClick={() => setTekst("")} aria-label="Zoekveld leegmaken"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-tekst-3 hover:text-tekst">
              <svg aria-hidden viewBox="0 0 20 20" className="size-4" stroke="currentColor" strokeWidth="2">
                <path d="m5 5 10 10M15 5 5 15" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>

        {filters.length > 0 && (
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:p-0">
            {filters.map((f) => (
              <FilterPil key={f.naam} label={f.label} opties={f.opties} waarde={waarden[f.naam] ?? ""} onKies={(v) => ga({ [f.naam]: v })} />
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 text-sm text-tekst-2" aria-live="polite">
        <span className={bezig ? "opacity-60" : undefined}>
          {ietsActief && totaal != null
            ? <><span className="font-medium text-tekst">{aantal}</span> van {totaal} {eenheid}</>
            : <>{totaal ?? aantal} {eenheid}</>}
        </span>
        {ietsActief && (
          <button type="button" onClick={() => { if (tekst) overslaan.current = true; setTekst(""); ga(Object.fromEntries([["q", ""], ...filters.map((f) => [f.naam, ""])])); }}
            className="text-merk hover:underline">
            Filters wissen
          </button>
        )}
      </div>
    </div>
  );
}
