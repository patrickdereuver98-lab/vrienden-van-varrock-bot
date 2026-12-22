"use client";

import Link from "next/link";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { GrootteKiezer } from "@/components/Bingo";
import { BingoPlanning } from "@/components/BingoPlanning";
import { DropEventFormulier, templatePeriode } from "@/components/DropEventFormulier";
import { EventFormulier, plusZevenDagen, standaardTijd, type AnderEvent, type EventVoorstel, type Periode } from "@/components/EventFormulier";
import { SoortIcoon } from "@/components/SoortIcoon";
import { Stap } from "@/components/Stap";
import { StemEventOpsteller } from "@/components/StemEventOpsteller";
import { Kaart, Melding } from "@/components/ui";
import { maakBingo } from "@/lib/acties-bingo";
import type { EventTemplate } from "@/lib/data";
import { EVENT_KEUZES, type EventKeuze } from "@/lib/domein/eventkeuzes";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";
import type { StemOptie } from "@/lib/domein/stemevent";
import { datumTekst, lokaalNaarUtc } from "@/lib/domein/tijd";

/** "Nieuw event": kies de soort, en bij een boss- of skillweek welke. Titel en tijd blijven staan als je wisselt. */
export function NieuwEvent({ voorstel, anderen, templates, template, stemOpties, serverEmojis, bingoKanaal, dropKanaal }: {
  voorstel: EventVoorstel; anderen: AnderEvent[];
  templates: EventTemplate[]; template: EventTemplate | null;
  stemOpties: StemOptie[]; serverEmojis: string[]; bingoKanaal: boolean; dropKanaal: string;
}) {
  const uitLink = keuzeUitLink(voorstel);
  const [keuze, setKeuze] = useState<Keuze | null>(uitLink);
  // Het menu "Nieuw" kan de soort in de link veranderen terwijl deze pagina al openstaat.
  const [vorigeLink, setVorigeLink] = useState(voorstel.type);
  if (vorigeLink !== voorstel.type) {
    setVorigeLink(voorstel.type);
    setKeuze(uitLink);
  }
  const soort = keuze?.soort;

  const [titel, setTitel] = useState<string | null>(voorstel.titel ?? (voorstel.item ? `Haal de ${voorstel.item}` : null));
  // Een onleesbare ?start= uit een link telt niet.
  const [periode, setPeriode] = useState<Periode | null>(() => (voorstel.start && datumTekst(voorstel.start)
    ? { start: voorstel.start, eind: plusZevenDagen(voorstel.start) } : null));
  // Een aangeklikte drop-template vult zijn eigen naam en tijden in, ook als je al iets had staan.
  const [vorigeTemplate, setVorigeTemplate] = useState(template?.id);
  if (vorigeTemplate !== template?.id) {
    setVorigeTemplate(template?.id);
    if (template) {
      setTitel(template.titel || titel);
      setPeriode(templatePeriode(template));
    }
  }
  const [standaard] = useState<Periode>(() => ({ start: standaardTijd(1), eind: standaardTijd(8) }));
  // Een half leeggemaakt datumveld telt niet.
  const later = periode && datumTekst(periode.start) && datumTekst(periode.eind) && lokaalNaarUtc(periode.start) > new Date() ? periode : null;
  const gemini = `/berichten?${new URLSearchParams({ stemmen: "ja", ...(titel ? { titel } : {}) })}`;

  // Van soort wisselen: de gekozen boss of skill blijft alleen staan als hij er ook bij hoort.
  const kiesSoort = (nieuw: EventKeuze) => setKeuze((oud) => ({
    soort: nieuw, metric: oud && metricsVoor(nieuw).includes(oud.metric) ? oud.metric : "",
  }));
  const metrics = soort ? metricsVoor(soort) : [];
  const klaarVoorStap2 = !!keuze && (keuze.metric !== "" || (soort !== "BOTW" && soort !== "SOTW"));

  return (
    <>
      <Stap nummer={1} titel="Wat gaan we doen?">
        <Kaart className="max-w-3xl">
          <div className="grid gap-2 sm:grid-cols-3">
            {EVENT_KEUZES.map((k) => (
              <button key={k.soort} type="button" aria-pressed={soort === k.soort} onClick={() => kiesSoort(k.soort)}
                className={`knop-secundair !justify-start !py-3 ${soort === k.soort ? "!border-merk !bg-goud-zacht" : ""}`}>
                <SoortIcoon soort={k.soort} />{k.naam}
              </button>
            ))}
          </div>
          {keuze && <p className="mt-3 text-hulp text-tekst-3">{EVENT_KEUZES.find((k) => k.soort === soort)?.uitleg}</p>}
          {keuze && metrics.length > 0 && (
            <div className="mt-4 max-w-sm">
              <label className="label" htmlFor="kies-metric">
                {soort === "BOTW" ? "Welke boss?" : soort === "SOTW" ? "Welke skill?" : "Boss of skill (optioneel)"}
              </label>
              <select id="kies-metric" className="veld" value={keuze.metric} onChange={(e) => setKeuze({ ...keuze, metric: e.target.value })}>
                <option value="">{soort === "LOS" ? "Geen" : "Kies…"}</option>
                {metrics.map((m) => <option key={m} value={m}>{metricLabel(m)}</option>)}
              </select>
            </div>
          )}
        </Kaart>
      </Stap>
      {keuze && klaarVoorStap2 && (
        <div className="mt-7">
          {(soort === "LOS" || soort === "BOTW" || soort === "SOTW") && (
            <EventFormulier key={`${soort}-${keuze.metric}`} type={soort} metric={keuze.metric} titel={titel ?? ""} onTitel={setTitel}
              periode={periode ?? standaard} onPeriode={setPeriode} anderen={anderen} serverEmojis={serverEmojis} />
          )}
          {soort === "DROP" && (
            <Stap nummer={2} titel="Instellen">
              <Kaart className="max-w-3xl">
                <DropEventFormulier key={keuze.item ?? ""} serverEmojis={serverEmojis} templates={keuze.item ? [] : templates}
                  gekozen={keuze.item ? null : template} basisHref="/events/nieuw?soort=DROP" items={keuze.item ? [keuze.item] : undefined}
                  standaardKanaal={dropKanaal} titel={titel} onTitel={setTitel} periode={periode} onPeriode={setPeriode} />
              </Kaart>
            </Stap>
          )}
          {soort === "BINGO" && (
            <Stap nummer={2} titel="Bingo instellen">
              {!bingoKanaal && (
                <Melding soort="waarschuwing">
                  Er is nog geen #bingo-kanaal ingesteld. Doe dat bij <Link href="/instellingen?tab=kanalen" className="underline">Instellingen</Link> of
                  in Discord met <code>/config kanaal bingo</code>.
                </Melding>
              )}
              <Kaart className="max-w-3xl" uitleg="Na het aanmaken zet je de items erop en verdeel je de teams. Er gaat nog niets naar Discord.">
                <ActieFormulier actie={maakBingo} className="space-y-4">
                  <div>
                    <label className="label" htmlFor="bingo-titel">Titel</label>
                    <input id="bingo-titel" name="titel" required maxLength={80} placeholder="bv. Winterbingo" className="veld"
                      value={titel ?? ""} onChange={(e) => setTitel(e.target.value)} />
                  </div>
                  <GrootteKiezer waarde={5} />
                  <BingoPlanning start={later && lokaalNaarUtc(later.start).toISOString()} eind={later && lokaalNaarUtc(later.eind).toISOString()} />
                  <Knop>Aanmaken en items kiezen</Knop>
                </ActieFormulier>
              </Kaart>
            </Stap>
          )}
          {soort === "STEM" && (
            <Stap nummer={2} titel="Waar mogen de leden op stemmen?">
              <Kaart>
                <p className="mb-5 text-sm text-tekst-2">
                  Stel het stembericht hier samen, of <Link href={gemini} className="font-semibold text-merk underline">laat Gemini het schrijven</Link>.
                  De uitslag komt bij <Link href="/events/stemmen" className="text-merk underline">Stemmen</Link>.
                </p>
                <StemEventOpsteller catalogus={stemOpties} serverEmojis={serverEmojis}
                  beginWanneer={later ? datumTekst(later.start) ?? "" : ""} />
              </Kaart>
            </Stap>
          )}
        </div>
      )}
    </>
  );
}

type Keuze = { soort: EventKeuze; metric: string; item?: string };

/** Welke bosses of skills je bij deze soort kunt kiezen. */
function metricsVoor(soort: EventKeuze): readonly string[] {
  return soort === "BOTW" ? BOSSES : soort === "SOTW" ? SKILLS : soort === "LOS" ? [...BOSSES, ...SKILLS] : [];
}

/** ?soort= en ?metric= uit een link (Events, menu "Nieuw", winnaar van een stemming). */
function keuzeUitLink(v: EventVoorstel): Keuze | null {
  const soort = EVENT_KEUZES.find((k) => k.soort === v.type)?.soort;
  if (!soort) return null;
  if (soort === "DROP") return { soort, metric: "", item: v.item };
  return { soort, metric: v.metric && metricsVoor(soort).includes(v.metric) ? v.metric : "" };
}
