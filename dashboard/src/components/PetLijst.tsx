"use client";

import { Search } from "lucide-react";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { wielPetActief, wielPetCategorie } from "@/lib/acties-wiel";
import { CATEGORIEEN, type WielPet, zoekPets } from "@/lib/domein/wiel";

export type Behaald = { pet: string; wie: string; wanneer: string };

/** Alle pets in één lijst: zoeken (ook op bossnaam), tabjes voor de stand en filteren op wiel. */
export function PetLijst({ pets, behaald }: { pets: WielPet[]; behaald: Behaald[] }) {
  const [tab, setTab] = useState<"halen" | "behaald" | "eraf">("halen");
  const [wiel, setWiel] = useState("Alle");
  const [zoek, setZoek] = useState("");
  const wins = new Map<string, Behaald[]>();
  for (const b of behaald) wins.set(b.pet, [...(wins.get(b.pet) ?? []), b]);

  const vanWiel = pets.filter((p) => wiel === "Alle" || p.categorie === wiel);
  const stapels = {
    halen: vanWiel.filter((p) => p.actief),
    behaald: vanWiel.filter((p) => wins.has(p.naam)),
    eraf: vanWiel.filter((p) => !p.actief && !wins.has(p.naam)),
  };
  const treffers = zoek.trim() ? new Set(zoekPets(stapels[tab].map((p) => p.naam), zoek)) : null;
  const lijst = stapels[tab].filter((p) => !treffers || treffers.has(p.naam));
  const pil = (aan: boolean) => `min-h-11 rounded-full px-4 text-sm font-medium sm:min-h-9 ${aan ? "bg-tekst text-white" : "bg-tekst/5 text-tekst hover:text-merk"}`;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Stand" className="flex gap-2">
          {([["halen", "Te halen"], ["behaald", "Behaald"], ["eraf", "Eraf"]] as const).map(([k, naam]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={pil(tab === k)}>
              {naam} ({stapels[k].length})
            </button>
          ))}
        </div>
        <div role="group" aria-label="Wiel" className="flex gap-2">
          {["Alle", ...CATEGORIEEN].map((c) => (
            <button key={c} type="button" aria-pressed={wiel === c} onClick={() => setWiel(c)} className={pil(wiel === c)}>{c}</button>
          ))}
        </div>
        <div className="relative min-w-52 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-tekst-3" />
          <input type="search" aria-label="Zoek een pet" placeholder="Zoek op pet of boss" className="veld !pl-9" value={zoek}
            onChange={(e) => setZoek(e.target.value)} />
        </div>
      </div>
      {/* Vaste hoogte: bij zoeken of wisselen verspringt de pagina niet. */}
      <ul className="mt-3 grid h-80 content-start gap-x-6 overflow-auto pr-2 md:grid-cols-2 xl:grid-cols-3">
        {lijst.map((p) => (
          <li key={p.naam} className="flex min-h-12 items-center justify-between gap-2 border-b border-paneel-rand text-sm">
            <span className="min-w-0">
              <span className="block truncate font-medium">{p.naam}</span>
              <span className="block truncate text-hulp text-tekst-3">
                {tab === "behaald" ? wins.get(p.naam)!.map((b) => `${b.wie}, ${b.wanneer}`).join(" · ") : p.categorie}
              </span>
            </span>
            <span className="flex shrink-0 gap-1">
              {CATEGORIEEN.filter((a) => a !== p.categorie).map((a) => (
                <ActieFormulier key={a} actie={wielPetCategorie} stil>
                  <input type="hidden" name="naam" value={p.naam} />
                  <input type="hidden" name="categorie" value={a} />
                  <Knop klein variant="ghost">Naar {a}</Knop>
                </ActieFormulier>
              ))}
              <ActieFormulier actie={wielPetActief} stil>
                <input type="hidden" name="naam" value={p.naam} />
                <input type="hidden" name="actief" value={p.actief ? "nee" : "ja"} />
                <Knop klein variant="ghost">{p.actief ? "Eraf" : "Erop"}</Knop>
              </ActieFormulier>
            </span>
          </li>
        ))}
        {!lijst.length && <li className="py-3 text-sm text-tekst-3">Niets gevonden.</li>}
      </ul>
    </>
  );
}
