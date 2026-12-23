"use client";

import { useState } from "react";

import { MAX_PRIJZEN } from "@/lib/domein/events";

/**
 * Aantal winnaars kiezen en per plek een prijs invullen (velden heten `prijs`). `prijzen` heeft één vak per winnaar;
 * de ouder bewaart hem. `enkel` = één prijs die voor elke winnaar geldt (event met een doel).
 */
export function PrijsVelden({ prijzen, onPrijzen, id = "prijs", enkel = false, teams = false }: {
  prijzen: string[]; onPrijzen: (prijzen: string[]) => void;
  id?: string; enkel?: boolean; teams?: boolean;
}) {
  // Wat je typt in het aantal ("1" op weg naar "12") mag prijzen verderop niet wissen.
  const [bewaard, setBewaard] = useState<string[]>([]);
  const [getypt, setGetypt] = useState<string | null>(null);

  const zetAantal = (aantal: number) => {
    const alles = [...prijzen, ...bewaard.slice(prijzen.length)];
    setBewaard(alles);
    onPrijzen(Array.from({ length: aantal }, (_, i) => alles[i] ?? ""));
  };
  const zet = (plek: number, prijs: string) =>
    onPrijzen(Array.from({ length: Math.max(prijzen.length, plek + 1) }, (_, i) => (i === plek ? prijs : prijzen[i] ?? "")));

  if (enkel) {
    return (
      <div className="sm:max-w-xs">
        <label className="label" htmlFor={`${id}-0`}>Prijs per winnaar</label>
        <input id={`${id}-0`} name="prijs" maxLength={60} className="veld" value={prijzen[0] ?? ""} placeholder="bv. 10M gp"
          onChange={(e) => zet(0, e.target.value)} />
      </div>
    );
  }

  const laatste = prijzen.findLastIndex((p) => p.trim());
  const zonder = laatste < 0 ? 0 : prijzen.length - laatste - 1;
  const gat = prijzen.findIndex((p, i) => i < laatste && !p.trim());
  return (
    <div className="space-y-3">
      <div className="sm:max-w-xs">
        <label className="label" htmlFor={`${id}-aantal`}>{teams ? "Aantal winnende teams" : "Aantal winnaars"}</label>
        <input id={`${id}-aantal`} type="number" inputMode="numeric" min={1} max={MAX_PRIJZEN} className="veld"
          value={getypt ?? prijzen.length} onBlur={() => setGetypt(null)}
          onChange={(e) => {
            setGetypt(e.target.value);
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= 1 && n <= MAX_PRIJZEN) zetAantal(n);
          }} />
        <p className="mt-1 text-hulp text-tekst-3">Van 1 tot {MAX_PRIJZEN}. Geen prijzen? Laat de vakken leeg.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {prijzen.map((prijs, i) => (
          <div key={i}>
            <label className="label" htmlFor={`${id}-${i}`}>{i + 1}e plek</label>
            <input id={`${id}-${i}`} name="prijs" data-veld={i === gat ? "prijs" : undefined} maxLength={60} className="veld"
              value={prijs} placeholder={i === 0 ? "bv. 10M gp" : "optioneel"} onChange={(e) => zet(i, e.target.value)} />
          </div>
        ))}
      </div>
      {zonder > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-hulp text-tekst-3">
          {zonder === 1 ? `Plek ${prijzen.length} heeft nog geen prijs.` : `Plek ${laatste + 2} t/m ${prijzen.length} hebben nog geen prijs.`}
          <button type="button" className="knop-secundair knop-klein"
            onClick={() => onPrijzen(prijzen.map((p, i) => (i > laatste ? prijzen[laatste] : p)))}>
            Ook {prijzen[laatste].trim()} geven
          </button>
        </p>
      )}
    </div>
  );
}

/** Genoeg vakken om te beginnen: wat er al staat, anders drie lege. */
export const beginPrijzen = (oud?: string[] | null) => (oud?.length ? oud : ["", "", ""]);

/** Dezelfde velden voor een formulier dat de prijzen zelf niet hoeft te weten. */
export function PrijsVeldenLos({ begin, ...rest }: {
  begin?: string[] | null; id?: string; enkel?: boolean; teams?: boolean;
}) {
  const [prijzen, setPrijzen] = useState(() => beginPrijzen(begin));
  return <PrijsVelden prijzen={prijzen} onPrijzen={setPrijzen} {...rest} />;
}
