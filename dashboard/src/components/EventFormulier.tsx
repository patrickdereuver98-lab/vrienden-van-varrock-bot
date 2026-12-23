"use client";

import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { EventTekstVelden } from "@/components/EventTekstVelden";
import { PeriodeVelden } from "@/components/PeriodeVelden";
import { PingKiezer } from "@/components/PingKiezer";
import { Schrijfveld } from "@/components/Schrijfveld";
import { Stap } from "@/components/Stap";
import { maakEvent } from "@/lib/acties";
import { metSoort, prijzenUitVelden } from "@/lib/domein/events";
import { SKILLS, metricLabel } from "@/lib/domein/osrs";
import { datumTekst, lokaalNaarUtc, toonTijd } from "@/lib/domein/tijd";

export function standaardTijd(dagenVooruit: number): string {
  const d = new Date(Date.now() + dagenVooruit * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T20:00`;
}

export function plusZevenDagen(lokaal: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(lokaal);
  if (!m) return standaardTijd(8);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 7));
  return `${d.toISOString().slice(0, 10)}T${m[4]}`;
}

/** Waarden om mee te beginnen, bv. de winnaar van een stemevent. Alles blijft aan te passen. */
export type EventVoorstel = {
  type?: string; metric?: string; titel?: string; start?: string; item?: string;
  /** Van een eerder event ("Nog een keer"). */
  doel?: string; winnaars?: string; prijzen?: string[];
};

/** Wat er al gepland staat, voor de hints bij de boss en de datum. */
export type AnderEvent = { titel: string; metric: string; start: string; eind: string };

export type Periode = { start: string; eind: string };

/** Stap 2 t/m 4 voor een los event, BOTW of SOTW. Titel en tijd horen bij de pagina, zodat ze blijven staan. */
export function EventFormulier({ type, metric, titel, onTitel, periode, onPeriode, anderen = [], serverEmojis, begin, rollen = [] }: {
  rollen?: { id: string; naam: string }[];
  begin?: EventVoorstel;
  serverEmojis: string[];
  type: "LOS" | "BOTW" | "SOTW"; metric: string;
  titel: string; onTitel: (titel: string) => void;
  periode: Periode; onPeriode: (periode: Periode) => void;
  anderen?: AnderEvent[];
}) {
  const los = type === "LOS";
  const [prijzen, setPrijzen] = useState(() => {
    const oud = begin?.prijzen ?? [];
    return Array.from({ length: Math.max(3, oud.length) }, (_, i) => oud[i] ?? "");
  });
  const [doel, setDoel] = useState(begin?.doel ?? "");
  const [winnaars, setWinnaars] = useState(begin?.winnaars ?? "");
  const [aankondiging, setAankondiging] = useState("");
  const eenheidNaam = SKILLS.includes(metric) ? "XP" : "KC";

  // De prijzen gaan als één regel naar de actie, net als voorheen.
  const prijsRegel = (doel.trim() ? prijzen.slice(0, 1) : prijzen).map((x) => x.trim()).filter(Boolean).join("\n");
  const vorige = metric ? anderen.filter((a) => a.metric === metric).sort((a, b) => b.start.localeCompare(a.start))[0] : undefined;
  // Een leeg of half ingevuld datumveld geeft geen hint (en mag de pagina niet laten vallen).
  const heel = datumTekst(periode.start) && datumTekst(periode.eind);
  const van = heel ? lokaalNaarUtc(periode.start).getTime() : 0;
  const tot = heel ? lokaalNaarUtc(periode.eind).getTime() : 0;
  const tegelijk = van < tot ? anderen.filter((a) => Date.parse(a.start) < tot && Date.parse(a.eind) > van) : [];

  const vraag = () => ({
    soort_event: los ? "Clan-event" : type === "BOTW" ? "Boss of the Week" : "Skill of the Week",
    titel, onderwerp: metric ? metricLabel(metric) : "", wanneer: periode.start, einde: periode.eind, prijzen: prijsRegel.replaceAll("\n", ", "),
    feiten: doel.trim() ? [`Doel: ${doel.trim()} ${eenheidNaam}`] : [],
  });

  // Volgorde in de pagina: invullen, voorbeeld, aanmaken. Op een breed scherm staat het voorbeeld ernaast.
  return (
    <ActieFormulier actie={maakEvent} className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="lg:col-start-1 lg:row-start-1">
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="metric" value={metric} />
        <Stap nummer={2} titel="Hoe heet het?">
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="titel">Titel</label>
              <input id="titel" name="titel" required maxLength={90} placeholder={los ? "Verzin zelf een naam" : `bv. ${metricLabel(metric)}-week`}
                className="veld" value={titel} onChange={(e) => onTitel(e.target.value)} />
              {vorige && <p className="mt-1 text-hulp text-tekst-3">{metricLabel(metric)} was voor het laatst een event op {toonTijd(vorige.start, "datum")}.</p>}
            </div>
            {metric && (
              <div>
                <label className="label" htmlFor="doel">Doel in {eenheidNaam} (optioneel)</label>
                <input id="doel" name="doel" inputMode="numeric" maxLength={12} className="veld" value={doel}
                  onChange={(e) => setDoel(e.target.value)} placeholder={eenheidNaam === "XP" ? "bv. 1m" : "bv. 100"} />
                {doel.trim() ? (
                  <>
                    <label className="label mt-3" htmlFor="doel_winnaars">Aantal winnaars</label>
                    <input id="doel_winnaars" name="doel_winnaars" type="number" min={1} max={50} className="veld" value={winnaars}
                      onChange={(e) => setWinnaars(e.target.value)} placeholder="leeg = iedereen" />
                    <p className="mt-1 text-hulp text-tekst-3">
                      {winnaars ? "Halen meer mensen het doel, dan winnen de hoogste scores." : "Iedereen die het doel haalt, krijgt de prijs."}
                    </p>
                  </>
                ) : <p className="mt-1 text-hulp text-tekst-3">Leeg = wie het meeste haalt, wint.</p>}
              </div>
            )}
          </div>
        </Stap>
        <Stap nummer={3} titel="Wanneer?">
          <PeriodeVelden gestuurd start={periode.start} eind={periode.eind} onWissel={(start, eind) => onPeriode({ start, eind })} />
          {tegelijk.length > 0 && (
            <p className="mt-2 text-hulp text-let-op">Loopt dan ook: {tegelijk.slice(0, 3).map((a) => a.titel).join(", ")}.</p>
          )}
        </Stap>
        <Stap nummer={4} titel="Prijzen (optioneel)">
          <div className="grid gap-3 sm:grid-cols-3">
            {(doel.trim() ? prijzen.slice(0, 1) : prijzen).map((prijs, i) => (
              <div key={i}>
                <label className="label" htmlFor={`prijs-${i}`}>{doel.trim() ? "Prijs per winnaar" : `${i + 1}e plek`}</label>
                <input id={`prijs-${i}`} maxLength={100} className="veld" value={prijs} placeholder={i === 0 ? "bv. 10M gp" : "optioneel"}
                  onChange={(e) => setPrijzen(prijzen.map((x, j) => (j === i ? e.target.value : x)))} />
              </div>
            ))}
          </div>
          <input type="hidden" name="prijzen" value={prijsRegel} />
        </Stap>
        <Stap nummer={5} titel="Aankondiging">
          <Schrijfveld id="aankondiging" name="aankondiging" label="Jouw tekst" required rows={9} serverEmojis={serverEmojis}
            waarde={aankondiging} onWaarde={setAankondiging} placeholder="Typ hier je aankondiging, of laat Gemini een voorstel doen."
            hulp="Precies deze tekst komt in Discord. De titel, tijden en prijzen staan er als los blokje onder."
            stijl="Zet de start, het einde en de prijzen niet als lijst in de tekst: die staan al onder het bericht."
            vraag={vraag} />
          <div className="mt-4"><PingKiezer rollen={rollen} /></div>
          <div className="mt-4"><EventTekstVelden metric={metric} serverEmojis={serverEmojis} vraag={vraag} /></div>
        </Stap>
      </div>

      <div className="lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <h2 className="breed mb-3 text-lg">Zo komt het in #events</h2>
        <div className="rounded-2xl bg-[#313338] p-5 text-sm text-[#dbdee1]">
          <p className="text-base font-bold text-white">📣 {metSoort(type, titel.trim() || "Titel van je event")}</p>
          {aankondiging.trim()
            ? <p className="mt-2 whitespace-pre-wrap break-words">{aankondiging}</p>
            : <p className="mt-2 italic text-[#b5bac1]">Hier komt jouw tekst.</p>}
          <dl className="mt-3 grid grid-cols-2 gap-3">
            <div><dt className="font-semibold text-white">Start</dt><dd>{datumTekst(periode.start) ?? "Kies een datum"}</dd></div>
            <div><dt className="font-semibold text-white">Einde</dt><dd>{datumTekst(periode.eind) ?? "Kies een datum"}</dd></div>
          </dl>
          {doel.trim() && metric && <p className="mt-3">🎯 Doel: {doel.trim()} {eenheidNaam}</p>}
          {prijsRegel && (
            <div className="mt-3">
              <p className="font-semibold text-white">🎁 Prijzen</p>
              <ol>{prijzenUitVelden(prijsRegel.split("\n")).map((x, i) => <li key={i}>{i + 1}. {x}</li>)}</ol>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl bg-paneel p-5 shadow-vlak lg:col-start-1 lg:row-start-2">
          <p className="mb-3 text-sm text-tekst-2">De bot plaatst dit binnen een minuut en zet het in de Discord-agenda.</p>
          <Knop bevestig={{
            vraag: `${titel.trim() || "Dit event"} aanmaken?`,
            uitleg: `Start ${datumTekst(periode.start) ?? "?"}, einde ${datumTekst(periode.eind) ?? "?"}. De bot kondigt het binnen een minuut aan in Discord.`,
            ja: "Aanmaken", nee: "Nog niet",
          }}>Event aanmaken</Knop>
      </div>
    </ActieFormulier>
  );
}
