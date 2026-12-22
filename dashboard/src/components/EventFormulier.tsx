"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { PeriodeVelden } from "@/components/PeriodeVelden";
import { SoortKeuze, Stap } from "@/components/SoortKeuze";
import { maakEvent } from "@/lib/acties";
import { metSoort, parsePrijzen, type EventType } from "@/lib/domein/events";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";
import { datumTekst, lokaalNaarUtc, toonTijd } from "@/lib/domein/tijd";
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

const SOORTEN = ["LOS", "BOTW", "SOTW"] as const;

/** Wat er al gepland staat, voor de hints bij de boss en de datum. */
export type AnderEvent = { titel: string; metric: string; start: string; eind: string };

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

export function EventFormulier({ voorstel = {}, standaardPrijzen = [], anderen = [] }: {
  voorstel?: EventVoorstel;
  /** Uit Instellingen > Events; vooraf ingevuld, leeg te maken. */
  standaardPrijzen?: string[];
  anderen?: AnderEvent[];
}) {
  const [type, setType] = useState<(typeof SOORTEN)[number]>(SOORTEN.find((s) => s === voorstel.type) ?? "LOS");
  const [zoek, setZoek] = useState("");
  const los = type === "LOS";
  const groepen = keuzesVoor(type, zoek);
  const opties = groepen.flatMap((g) => g.opties);
  const [metric, setMetric] = useState(() => kies(type, "", voorstel.metric ?? ""));
  const [titel, setTitel] = useState(voorstel.titel ?? "");
  // Een onleesbare ?start= uit een link telt niet.
  const begin = voorstel.start && datumTekst(voorstel.start) ? voorstel.start : undefined;
  const [periode, setPeriode] = useState(() => ({
    start: begin ?? standaardTijd(1),
    eind: begin ? plusZevenDagen(begin) : standaardTijd(8),
  }));
  const [prijzen, setPrijzen] = useState(() => Array.from({ length: Math.max(3, standaardPrijzen.length) }, (_, i) => standaardPrijzen[i] ?? ""));
  const wat = los ? "boss of skill" : type === "BOTW" ? "boss" : "skill";

  // De prijzen gaan als één regel naar de actie, net als voorheen.
  const prijsRegel = prijzen.map((x) => x.trim()).filter(Boolean).join(", ");
  const vorige = metric ? anderen.filter((a) => a.metric === metric).sort((a, b) => b.start.localeCompare(a.start))[0] : undefined;
  // Een leeg of half ingevuld datumveld geeft geen hint (en mag de pagina niet laten vallen).
  const heel = datumTekst(periode.start) && datumTekst(periode.eind);
  const van = heel ? lokaalNaarUtc(periode.start).getTime() : 0;
  const tot = heel ? lokaalNaarUtc(periode.eind).getTime() : 0;
  const tegelijk = van < tot ? anderen.filter((a) => Date.parse(a.start) < tot && Date.parse(a.eind) > van) : [];

  return (
    <ActieFormulier actie={maakEvent} className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div>
        <Stap nummer={1} titel="Wat voor event?">
          <SoortKeuze gekozen={type} onKies={(t) => { setType(t); setZoek(""); setMetric(kies(t, "", metric)); }} />
        </Stap>
        <Stap nummer={2} titel={los ? "Hoe heet het?" : `Hoe heet het, en welke ${wat}?`}>
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="titel">Titel</label>
              <input id="titel" name="titel" required maxLength={90} placeholder={los ? "Verzin zelf een naam" : "bv. Zulrah-week"}
                className="veld" value={titel} onChange={(e) => setTitel(e.target.value)} />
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
              {vorige && <p className="mt-1 text-hulp text-tekst-3">{metricLabel(metric)} was voor het laatst een event op {toonTijd(vorige.start, "datum")}.</p>}
              {los && (
                <p className="mt-1 text-hulp text-tekst-3">
                  Met een boss of skill houdt de bot de stand bij en plaatst hij de uitslag. Zonder: alleen de
                  aankondiging, de Discord-agenda en een herinnering.
                </p>
              )}
            </div>
          </div>
        </Stap>
        <Stap nummer={3} titel="Wanneer?">
          <PeriodeVelden start={periode.start} eind={periode.eind} onWissel={(start, eind) => setPeriode({ start, eind })} />
          {tegelijk.length > 0 && (
            <p className="mt-2 text-hulp text-let-op">Loopt dan ook: {tegelijk.slice(0, 3).map((a) => a.titel).join(", ")}.</p>
          )}
        </Stap>
        <Stap nummer={4} titel="Welke prijzen?">
          <div className="grid gap-3 sm:grid-cols-3">
            {prijzen.map((prijs, i) => (
              <div key={i}>
                <label className="label" htmlFor={`prijs-${i}`}>{i + 1}e plek</label>
                <input id={`prijs-${i}`} maxLength={100} className="veld" value={prijs} placeholder={i === 0 ? "bv. 10M gp" : "optioneel"}
                  onChange={(e) => setPrijzen(prijzen.map((x, j) => (j === i ? e.target.value : x)))} />
              </div>
            ))}
          </div>
          <input type="hidden" name="prijzen" value={prijsRegel} />
          {standaardPrijzen.length > 0 && <p className="mt-1 text-hulp text-tekst-3">Vooraf ingevuld met de standaardprijzen.</p>}
        </Stap>
      </div>

      <div className="lg:sticky lg:top-4 lg:self-start">
        <h2 className="breed mb-3 text-lg">Zo komt het in #events</h2>
        <div className="rounded-2xl bg-[#313338] p-5 text-sm text-[#dbdee1]">
          <p className="text-base font-bold text-white">📣 {metSoort(type, titel.trim() || "Titel van je event")}</p>
          <p className="mt-2 italic text-[#b5bac1]">Hier komt de tekst die de bot bij het plaatsen schrijft.</p>
          {metric && <p className="mt-2 text-[#8ab4f8]">📖 {metricLabel(metric)} op de OSRS Wiki</p>}
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <div><dt className="font-semibold text-white">Start</dt><dd>{datumTekst(periode.start) ?? "Kies een datum"}</dd></div>
            <div><dt className="font-semibold text-white">Einde</dt><dd>{datumTekst(periode.eind) ?? "Kies een datum"}</dd></div>
          </dl>
          {prijsRegel && (
            <div className="mt-3">
              <p className="font-semibold text-white">🎁 Prijzen</p>
              <ol>{parsePrijzen(prijsRegel).map((x, i) => <li key={i}>{i + 1}. {x}</li>)}</ol>
            </div>
          )}
          {metric && <p className="mt-3 text-xs text-[#b5bac1]">Update je account op Wise Old Man vóór de start, anders telt je voortgang niet mee.</p>}
        </div>
        <div className="mt-4 rounded-2xl bg-paneel p-5 shadow-vlak">
          <p className="mb-3 text-sm text-tekst-2">De bot plaatst dit binnen een minuut en zet het in de Discord-agenda.</p>
          <Knop bevestig={{
            vraag: `${titel.trim() || "Dit event"} aanmaken?`,
            uitleg: `Start ${datumTekst(periode.start) ?? "?"}, einde ${datumTekst(periode.eind) ?? "?"}. De bot kondigt het binnen een minuut aan in Discord.`,
            ja: "Aanmaken", nee: "Nog niet",
          }}>Event aanmaken</Knop>
        </div>
      </div>
    </ActieFormulier>
  );
}
