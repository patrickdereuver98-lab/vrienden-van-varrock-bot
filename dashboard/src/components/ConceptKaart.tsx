"use client";

import { Check, X } from "lucide-react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { keurConceptGoed, wijsConceptAf } from "@/lib/acties-events";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";

export type ConceptWaarden = {
  id: string; type: string; metric: string; title: string; start: string; eind: string; prijzen: string[];
  reden: string | null;
};

/** Voorstel van de bot: alles is aan te passen vóór het goedkeuren. */
export function ConceptKaart({ c }: { c: ConceptWaarden }) {
  const opties = [...(c.type === "BOTW" ? BOSSES : SKILLS)].sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "nl"));
  const veld = (naam: string) => `concept-${c.id}-${naam}`;
  return (
    <div className="rounded-lg border border-goud/30 bg-goud/[0.04] p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-goud-licht">
          {c.type === "BOTW" ? "Boss of the Week" : "Skill of the Week"}
        </span>
        <span className="text-hulp text-tekst-3">voorstel van de bot</span>
      </div>
      {c.reden && <p className="mb-3 text-sm text-tekst-2">{c.reden}</p>}
      <ActieFormulier actie={keurConceptGoed} className="grid gap-3">
        <input type="hidden" name="id" value={c.id} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={veld("titel")}>Titel</label>
            <input id={veld("titel")} name="titel" required maxLength={90} defaultValue={c.title} className="veld" />
          </div>
          <div>
            <label className="label" htmlFor={veld("metric")}>{c.type === "BOTW" ? "Boss" : "Skill"}</label>
            <select id={veld("metric")} name="metric" defaultValue={c.metric} className="veld">
              {opties.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={veld("start")}>Start (NL-tijd)</label>
            <input id={veld("start")} name="start" type="datetime-local" required defaultValue={c.start} className="veld" />
          </div>
          <div>
            <label className="label" htmlFor={veld("eind")}>Einde (NL-tijd)</label>
            <input id={veld("eind")} name="eind" type="datetime-local" required defaultValue={c.eind} className="veld" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor={veld("prijzen")}>Prijzen per plek</label>
          <input id={veld("prijzen")} name="prijzen" maxLength={600} defaultValue={c.prijzen.join(", ")}
            placeholder="bv. 10M gp, 5M gp, 2M gp" className="veld" />
        </div>
        <div><Knop><Check aria-hidden className="size-4" /> Goedkeuren en plannen</Knop></div>
      </ActieFormulier>
      <ActieFormulier actie={wijsConceptAf} className="mt-2">
        <input type="hidden" name="id" value={c.id} />
        <Knop variant="secundair"><X aria-hidden className="size-4" /> Ander voorstel</Knop>
      </ActieFormulier>
    </div>
  );
}
