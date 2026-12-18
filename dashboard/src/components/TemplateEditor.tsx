"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Emoji } from "@/components/DiscordTekst";
import { slaTemplateOp } from "@/lib/acties-berichten";
import { parseReacties, stelReactiesVoor, variabelen, type Template } from "@/lib/domein/templates";

export function TemplateEditor({ template }: { template?: Template }) {
  const [inhoud, setInhoud] = useState(template?.inhoud ?? "");
  const [reacties, setReacties] = useState((template?.reacties ?? []).join("\n"));
  const lezing = parseReacties(reacties);
  const vars = variabelen(inhoud);

  return (
    <ActieFormulier actie={slaTemplateOp} className="flex flex-col gap-4">
      {template && <input type="hidden" name="id" value={template.id} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
        <div>
          <label className="label" htmlFor="naam">Naam</label>
          <input id="naam" name="naam" className="veld" required maxLength={60} defaultValue={template?.naam} />
        </div>
        <div>
          <label className="label" htmlFor="soort">Soort</label>
          <select id="soort" name="soort" className="veld" defaultValue={template?.soort ?? "bericht"}>
            <option value="bericht">Bericht</option>
            <option value="poll">Stempoll</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="inhoud">Bericht</label>
        <textarea id="inhoud" name="inhoud" rows={14} maxLength={2000} className="veld font-mono"
          value={inhoud} onChange={(e) => setInhoud(e.target.value)} />
        <div className="mt-1 flex justify-between gap-2 text-xs text-slate-500">
          <span>Zet invulvelden tussen blokhaken, bv. [Dag] of [World]. Eigen emoji: {"<:naam:id>"}.</span>
          <span>{inhoud.length} / 2000</span>
        </div>
        {vars.length > 0 && <p className="mt-1 text-xs text-slate-400">Invulvelden: {vars.map((v) => `[${v}]`).join(" ")}</p>}
      </div>
      <div>
        <div className="flex items-end justify-between gap-2">
          <label className="label" htmlFor="reacties">Reacties (één per regel, in volgorde)</label>
          <button type="button" className="mb-1 text-xs text-goud-licht hover:underline"
            onClick={() => setReacties(stelReactiesVoor(inhoud).join("\n"))}>
            Haal uit de optieregels
          </button>
        </div>
        <textarea id="reacties" name="reacties" rows={4} className="veld font-mono"
          value={reacties} onChange={(e) => setReacties(e.target.value)} />
        {lezing.fout
          ? <p className="mt-1 text-sm text-rose-300">{lezing.fout}</p>
          : <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-400">
              {lezing.reacties.length ? lezing.reacties.map((r) => <Emoji key={r} tekst={r} />) : "Geen reacties."}
            </p>}
      </div>
      <div><Knop>{template ? "Template opslaan" : "Template aanmaken"}</Knop></div>
    </ActieFormulier>
  );
}
