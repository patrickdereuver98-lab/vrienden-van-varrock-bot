"use client";

import Link from "next/link";
import { useState } from "react";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { GrootteKiezer } from "@/components/Bingo";
import { BingoPlanning } from "@/components/BingoPlanning";
import { DropEventFormulier, templatePeriode } from "@/components/DropEventFormulier";
import { EventFormulier, plusZevenDagen, standaardTijd, type AnderEvent, type EventVoorstel, type Periode } from "@/components/EventFormulier";
import { SoortKeuze, Stap, isSoort, type Soort } from "@/components/SoortKeuze";
import { StemEventOpsteller } from "@/components/StemEventOpsteller";
import { Kaart, Melding } from "@/components/ui";
import { maakBingo } from "@/lib/acties-bingo";
import type { EventTemplate } from "@/lib/data";
import type { StemOptie } from "@/lib/domein/stemevent";
import { datumTekst, lokaalNaarUtc } from "@/lib/domein/tijd";

/**
 * "Nieuw event": eerst de soort, dan de stappen op dezelfde pagina. Een soort die je al open had blijft staan
 * (alleen verborgen), dus wisselen kost je geen invoer. Titel en tijd gelden voor alle soorten.
 */
export function NieuwEvent({ voorstel, standaardPrijzen, anderen, templates, template, stemOpties, serverEmojis, bingoKanaal }: {
  voorstel: EventVoorstel; standaardPrijzen: string[]; anderen: AnderEvent[];
  templates: EventTemplate[]; template: EventTemplate | null;
  stemOpties: StemOptie[]; serverEmojis: string[]; bingoKanaal: boolean;
}) {
  const uitLink: Soort = isSoort(voorstel.type) ? voorstel.type : "LOS";
  const [soort, setSoort] = useState<Soort>(uitLink);
  const [bezocht, setBezocht] = useState<Soort[]>([uitLink]);
  const kies = (s: Soort) => { setSoort(s); setBezocht((b) => (b.includes(s) ? b : [...b, s])); };
  // Het menu "Nieuw" kan de soort in de link veranderen terwijl deze pagina al openstaat.
  const [vorigeLink, setVorigeLink] = useState(uitLink);
  if (vorigeLink !== uitLink) {
    setVorigeLink(uitLink);
    kies(uitLink);
  }

  const [titel, setTitel] = useState<string | null>(voorstel.titel ?? null);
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
  const event = soort === "LOS" || soort === "BOTW" || soort === "SOTW" ? soort : null;
  const [eventSoort, setEventSoort] = useState<"LOS" | "BOTW" | "SOTW">(event ?? "LOS");
  if (event && event !== eventSoort) setEventSoort(event);
  const heeftEvent = bezocht.some((s) => s === "LOS" || s === "BOTW" || s === "SOTW");
  // Een half leeggemaakt datumveld telt niet.
  const later = periode && datumTekst(periode.start) && datumTekst(periode.eind) && lokaalNaarUtc(periode.start) > new Date() ? periode : null;
  const gemini = `/berichten?${new URLSearchParams({ stemmen: "ja", ...(titel ? { titel } : {}) })}`;

  return (
    <>
      <Stap nummer={1} titel="Wat voor event?"><SoortKeuze gekozen={soort} onKies={kies} /></Stap>
      <div className="mt-7">
        {heeftEvent && (
          <div hidden={!event}>
            <EventFormulier type={eventSoort} titel={titel ?? ""} onTitel={setTitel} periode={periode ?? standaard} onPeriode={setPeriode}
              voorstel={voorstel} standaardPrijzen={standaardPrijzen} anderen={anderen} />
          </div>
        )}
        {bezocht.includes("DROP") && (
          <div hidden={soort !== "DROP"}>
            <Stap nummer={2} titel="Drop-event instellen">
              <Kaart className="max-w-3xl">
                <DropEventFormulier serverEmojis={serverEmojis} templates={templates} gekozen={template} basisHref="/events/nieuw?soort=DROP"
                  titel={titel} onTitel={setTitel} periode={periode} onPeriode={setPeriode} />
              </Kaart>
            </Stap>
          </div>
        )}
        {bezocht.includes("BINGO") && (
          <div hidden={soort !== "BINGO"}>
            <Stap nummer={2} titel="Bingo instellen">
              {!bingoKanaal && (
                <Melding soort="waarschuwing">
                  Er is nog geen #bingo-kanaal ingesteld. Doe dat bij <Link href="/events/instellingen?tab=kanalen" className="underline">Instellingen</Link> of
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
          </div>
        )}
        {bezocht.includes("STEM") && (
          <div hidden={soort !== "STEM"}>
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
          </div>
        )}
      </div>
    </>
  );
}
