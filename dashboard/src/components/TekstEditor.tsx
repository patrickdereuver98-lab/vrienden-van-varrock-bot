"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { slaTekstOp } from "@/lib/acties";
import { VOORBEELD, maxLengte, onbekendePlaceholders, vulIn, type TekstDefinitie } from "@/lib/domein/teksten";

export function TekstEditor({ definitie, huidig, aangepast, info }: {
  definitie: TekstDefinitie; huidig: string; aangepast: boolean; info: string;
}) {
  const [inhoud, setInhoud] = useState(huidig);
  // Na opslaan of terugzetten komt er een nieuwe tekst van de server: neem die over.
  const [vorige, setVorige] = useState(huidig);
  if (huidig !== vorige) {
    setVorige(huidig);
    setInhoud(huidig);
  }
  const limiet = maxLengte(definitie.key);
  const onbekend = onbekendePlaceholders(definitie.key, inhoud);

  return (
    <section className="rounded-lg border border-paneel-rand bg-paneel p-5">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-white">{definitie.titel}</h2>
        <span className="text-xs text-slate-500">{info}</span>
      </div>
      <p className="mb-3 text-sm text-slate-400">{definitie.uitleg}</p>
      {definitie.placeholders.length > 0 && (
        <p className="mb-3 flex flex-wrap gap-1 text-xs text-slate-400">
          Invullen:
          {definitie.placeholders.map((p) => (
            <button key={p} type="button" onClick={() => setInhoud((t) => `${t}{${p}}`)}
              className="rounded bg-white/5 px-1.5 font-mono text-goud-licht hover:bg-white/10">{`{${p}}`}</button>
          ))}
        </p>
      )}
      <ActieFormulier actie={slaTekstOp}>
        <input type="hidden" name="key" value={definitie.key} />
        <textarea name="inhoud" value={inhoud} onChange={(e) => setInhoud(e.target.value)} maxLength={limiet} rows={8}
          className="veld font-mono" aria-label={definitie.titel} />
        <div className="mt-1 text-right text-xs text-slate-500">{inhoud.length} / {limiet}</div>
        {onbekend.length > 0 && (
          <p className="mt-2 text-sm text-amber-300">
            Deze placeholders kent de bot niet en blijven letterlijk staan: {onbekend.map((p) => `{${p}}`).join(", ")}
          </p>
        )}
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-slate-400 hover:text-white">Voorbeeld</summary>
          <p className="mt-2 whitespace-pre-wrap rounded-md bg-achtergrond p-3 text-slate-200">
            {vulIn(inhoud, VOORBEELD, limiet)}
          </p>
        </details>
        <div className="mt-4 flex gap-2">
          <Knop>Opslaan</Knop>
          <Knop variant="secundair" naam="herstel" waarde="1" uit={!aangepast}>Standaardtekst terugzetten</Knop>
        </div>
      </ActieFormulier>
    </section>
  );
}
