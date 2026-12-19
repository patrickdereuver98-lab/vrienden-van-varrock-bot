"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { maakEvent } from "@/lib/acties";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";
import { bevatAlles, normaliseer } from "@/lib/domein/zoek";

function standaardTijd(dagenVooruit: number): string {
  const d = new Date(Date.now() + dagenVooruit * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T20:00`;
}

function plusZevenDagen(lokaal: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(lokaal);
  if (!m) return standaardTijd(8);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 7));
  return `${d.toISOString().slice(0, 10)}T${m[4]}`;
}

/** Voorstel om mee te beginnen, bv. de winnaar van een stemevent. Alles blijft aan te passen. */
export type EventVoorstel = { type?: string; metric?: string; titel?: string; start?: string };

export function EventFormulier({ voorstel = {} }: { voorstel?: EventVoorstel }) {
  const [type, setType] = useState<"BOTW" | "SOTW">(voorstel.type === "SOTW" ? "SOTW" : "BOTW");
  const [zoek, setZoek] = useState("");
  const alle = [...(type === "BOTW" ? BOSSES : SKILLS)].sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "nl"));
  const woorden = normaliseer(zoek).split(" ").filter(Boolean);
  const opties = alle.filter((m) => bevatAlles(woorden, [m, metricLabel(m)]));
  return (
    <ActieFormulier actie={maakEvent} className="space-y-4">
      <fieldset className="flex gap-2">
        {(["BOTW", "SOTW"] as const).map((t) => (
          <label key={t} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-center text-sm ${
            type === t ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-tekst"}`}>
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => { setType(t); setZoek(""); }} className="sr-only" />
            {t === "BOTW" ? "Boss of the Week" : "Skill of the Week"}
          </label>
        ))}
      </fieldset>
      <div>
        <label className="label" htmlFor="titel">Titel</label>
        <input id="titel" name="titel" required maxLength={90} placeholder="bv. Zulrah-week" className="veld" defaultValue={voorstel.titel} />
      </div>
      <div>
        <label className="label" htmlFor="metric">{type === "BOTW" ? "Boss" : "Skill"}</label>
        <input type="search" value={zoek} onChange={(e) => setZoek(e.target.value)} className="veld mb-2"
          placeholder={type === "BOTW" ? `Zoek in ${alle.length} bosses, bv. jad of nex` : "Zoek een skill"}
          aria-label={type === "BOTW" ? "Zoek een boss" : "Zoek een skill"} autoComplete="off" />
        <select id="metric" name="metric" key={`${type}-${zoek}`} required className="veld"
          size={zoek && opties.length > 1 ? Math.min(opties.length, 6) : undefined} defaultValue={voorstel.metric && opties.includes(voorstel.metric) ? voorstel.metric : opties[0]}>
          {opties.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}
        </select>
        {!opties.length && <p className="mt-1 text-xs text-let-op">Niets gevonden. Wise Old Man houdt alleen deze lijst bij.</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <DatumTijdVeld id="start" name="start" label="Start (NL-tijd)" required defaultValue={voorstel.start ?? standaardTijd(1)} />
        <DatumTijdVeld id="eind" name="eind" label="Einde (NL-tijd)" required defaultValue={voorstel.start ? plusZevenDagen(voorstel.start) : standaardTijd(8)} />
      </div>
      <div>
        <label className="label" htmlFor="prijzen">Prijzen (optioneel)</label>
        <input id="prijzen" name="prijzen" maxLength={600} placeholder="bv. 10M gp, 5M gp, 2M gp" className="veld" />
        <p className="mt-1 text-hulp text-tekst-3">Per plek, gescheiden door komma&apos;s. Komen in de aankondiging en de uitslag.</p>
      </div>
      <Knop>Event aanmaken</Knop>
    </ActieFormulier>
  );
}
