"use client";

import Link from "next/link";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { PeriodeVelden } from "@/components/PeriodeVelden";
import { maakEvent } from "@/lib/acties";
import { SOORT_LABELS, type EventType } from "@/lib/domein/events";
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

/** Waarden om mee te beginnen, bv. de winnaar van een stemevent. Alles blijft aan te passen. */
export type EventVoorstel = { type?: string; metric?: string; titel?: string; start?: string };

const SOORTEN: EventType[] = ["LOS", "BOTW", "SOTW"];
const KEUZE = "cursor-pointer rounded-lg border px-3 py-2 text-center text-sm";

/** De bosses en/of skills die bij de soort en de zoekterm passen. */
function keuzesVoor(type: EventType, zoek: string) {
  const woorden = normaliseer(zoek).split(" ").filter(Boolean);
  const lijst = (metrics: readonly string[]) => metrics.filter((m) => bevatAlles(woorden, [m, metricLabel(m)]))
    .sort((a, b) => metricLabel(a).localeCompare(metricLabel(b), "nl"));
  return [
    { label: "Bosses", opties: type === "SOTW" ? [] : lijst(BOSSES) },
    { label: "Skills", opties: type === "BOTW" ? [] : lijst(SKILLS) },
  ].filter((g) => g.opties.length);
}

/** Houd de keuze vast zolang hij in de lijst staat; anders de eerste treffer (los event zonder zoekterm: geen). */
function kies(type: EventType, zoek: string, huidig: string): string {
  const opties = keuzesVoor(type, zoek).flatMap((g) => g.opties);
  return opties.includes(huidig) ? huidig : type === "LOS" && !zoek.trim() ? "" : opties[0] ?? "";
}

export function EventFormulier({ voorstel = {}, standaardPrijzen = [], dropHref, bingoHref }: {
  voorstel?: EventVoorstel;
  /** Uit Instellingen > Events; vooraf ingevuld, leeg te maken. */
  standaardPrijzen?: string[];
  /** Waar "Drop-event" heen gaat (dat heeft een eigen formulier). */
  dropHref?: string;
  /** Waar je een bingo opzet (kaart en teams, een eigen pagina). */
  bingoHref?: string;
}) {
  const [type, setType] = useState<EventType>(SOORTEN.find((s) => s === voorstel.type) ?? "LOS");
  const [zoek, setZoek] = useState("");
  const los = type === "LOS";
  const groepen = keuzesVoor(type, zoek);
  const opties = groepen.flatMap((g) => g.opties);
  const [metric, setMetric] = useState(() => kies(type, "", voorstel.metric ?? ""));
  const wat = los ? "boss of skill" : type === "BOTW" ? "boss" : "skill";
  return (
    <ActieFormulier actie={maakEvent} className="space-y-4">
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Soort event</legend>
        {SOORTEN.map((t) => (
          <label key={t} className={`${KEUZE} ${t === "LOS" ? "col-span-2" : ""} ${
            type === t ? "border-goud bg-goud/10 text-goud-licht" : "border-paneel-rand text-tekst"}`}>
            <input type="radio" name="type" value={t} checked={type === t} onChange={() => { setType(t); setZoek(""); setMetric(kies(t, "", metric)); }} className="sr-only" />
            {SOORT_LABELS[t]}
          </label>
        ))}
        {dropHref && (
          <Link href={dropHref} scroll={false} replace className={`${KEUZE} border-paneel-rand text-tekst hover:border-goud/50`}>
            {SOORT_LABELS.DROP}
          </Link>
        )}
        {bingoHref && (
          <Link href={bingoHref} className={`${KEUZE} border-paneel-rand text-tekst hover:border-goud/50`}>Bingo</Link>
        )}
      </fieldset>
      <div>
        <label className="label" htmlFor="titel">Titel</label>
        <input id="titel" name="titel" required maxLength={90} placeholder={los ? "Verzin zelf een naam" : "bv. Zulrah-week"} className="veld" defaultValue={voorstel.titel} />
      </div>
      <div>
        <label className="label" htmlFor="metric">{los ? "Boss of skill (optioneel)" : type === "BOTW" ? "Boss" : "Skill"}</label>
        <input type="search" value={zoek} onChange={(e) => { setZoek(e.target.value); setMetric(kies(type, e.target.value, metric)); }} className="veld mb-2"
          placeholder={type === "SOTW" ? "Zoek een skill" : `Zoek een ${wat}, bv. jad of nex`}
          aria-label={`Zoek een ${wat}`} autoComplete="off" />
        <select id="metric" name="metric" value={metric} onChange={(e) => setMetric(e.target.value)} required={!los || !!zoek.trim()} className="veld"
          size={zoek && opties.length > 1 ? Math.min(opties.length, 6) : undefined}>
          {los && !zoek.trim() && <option value="">Geen, alleen titel en tijd</option>}
          {groepen.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.opties.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}
            </optgroup>
          ))}
        </select>
        {!opties.length && <p className="mt-1 text-xs text-let-op">Niets gevonden. Wise Old Man houdt alleen deze lijst bij.</p>}
        {los && (
          <p className="mt-1 text-hulp text-tekst-3">
            Met een boss of skill houdt de bot de stand bij en plaatst hij de uitslag. Zonder: alleen de aankondiging, de
            Discord-agenda en een herinnering.
          </p>
        )}
      </div>
      <PeriodeVelden start={voorstel.start ?? standaardTijd(1)}
        eind={voorstel.start ? plusZevenDagen(voorstel.start) : standaardTijd(8)} />
      <div>
        <label className="label" htmlFor="prijzen">Prijzen (optioneel)</label>
        <input id="prijzen" name="prijzen" maxLength={600} placeholder="bv. 10M gp, 5M gp, 2M gp" className="veld"
          defaultValue={standaardPrijzen.join(", ")} />
        <p className="mt-1 text-hulp text-tekst-3">
          Per plek, gescheiden door komma&apos;s. Komen in de aankondiging en de uitslag.
          {standaardPrijzen.length > 0 && " Vooraf ingevuld met de standaardprijzen."}
        </p>
      </div>
      <Knop>Event aanmaken</Knop>
    </ActieFormulier>
  );
}
