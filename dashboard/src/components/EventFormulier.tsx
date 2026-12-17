"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { maakEvent } from "@/lib/acties";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";

function standaardTijd(dagenVooruit: number): string {
  const d = new Date(Date.now() + dagenVooruit * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T20:00`;
}

export function EventFormulier() {
  const [type, setType] = useState<"BOTW" | "SOTW">("BOTW");
  const opties = type === "BOTW" ? BOSSES : SKILLS;
  return (
    <ActieFormulier actie={maakEvent} className="space-y-4">
      <fieldset className="flex gap-2">
        {(["BOTW", "SOTW"] as const).map((t) => (
          <label key={t} className={`flex-1 cursor-pointer rounded-md border px-3 py-2 text-center text-sm ${
            type === t ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-slate-300"}`}>
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => setType(t)} className="sr-only" />
            {t === "BOTW" ? "Boss of the Week" : "Skill of the Week"}
          </label>
        ))}
      </fieldset>
      <div>
        <label className="label" htmlFor="titel">Titel</label>
        <input id="titel" name="titel" required maxLength={90} placeholder="bv. Zulrah-week" className="veld" />
      </div>
      <div>
        <label className="label" htmlFor="metric">{type === "BOTW" ? "Boss" : "Skill"}</label>
        <select id="metric" name="metric" key={type} className="veld">
          {opties.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="start">Start (NL-tijd)</label>
          <input id="start" name="start" type="datetime-local" required defaultValue={standaardTijd(1)} className="veld" />
        </div>
        <div>
          <label className="label" htmlFor="eind">Einde (NL-tijd)</label>
          <input id="eind" name="eind" type="datetime-local" required defaultValue={standaardTijd(8)} className="veld" />
        </div>
      </div>
      <Knop>Event aanmaken</Knop>
    </ActieFormulier>
  );
}
