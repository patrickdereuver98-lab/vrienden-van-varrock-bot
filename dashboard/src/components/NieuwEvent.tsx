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
import { WikiZoeker } from "@/components/WikiZoeker";
import { Kaart, Melding } from "@/components/ui";
import { maakBingo } from "@/lib/acties-bingo";
import type { EventTemplate } from "@/lib/data";
import type { Onderwerp } from "@/lib/domein/onderwerp";
import { BOSSES, SKILLS, metricLabel } from "@/lib/domein/osrs";
import type { StemOptie } from "@/lib/domein/stemevent";
import { datumTekst, lokaalNaarUtc } from "@/lib/domein/tijd";

/** "Nieuw event": zoek wat je gaat doen; dat bepaalt de soort. Titel en tijd blijven staan als je wisselt. */
export function NieuwEvent({ voorstel, standaardPrijzen, anderen, templates, template, stemOpties, serverEmojis, bingoKanaal, dropKanaal }: {
  voorstel: EventVoorstel; standaardPrijzen: string[]; anderen: AnderEvent[];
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

  const kies = (o: Onderwerp) => {
    if (o.soort === "boss") setKeuze({ soort: "BOTW", metric: o.metric!, naam: o.naam });
    else if (o.soort === "skill") setKeuze({ soort: "SOTW", metric: o.metric!, naam: o.naam });
    else if (o.soort === "item") {
      setKeuze({ soort: "DROP", metric: "", naam: o.naam, item: o.naam });
      setTitel((t) => t || `Haal de ${o.naam}`);
    } else {
      setKeuze({ soort: "LOS", metric: "", naam: o.naam });
      setTitel((t) => t || o.naam);
    }
  };

  return (
    <>
      <Stap nummer={1} titel="Wat gaan we doen?">
        <Kaart className="max-w-3xl">
          {keuze ? (
            <p className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">{keuze.naam}</span>
              <span className="text-hulp text-tekst-3">{UITLEG[keuze.soort]}</span>
              <button type="button" className="knop-secundair ml-auto" onClick={() => setKeuze(null)}>Wijzig</button>
            </p>
          ) : (
            <>
              <WikiZoeker label="Wat gaan we doen?" onKies={kies} />
              <div className="mt-4 flex flex-wrap gap-2">
                {LOSSE_KEUZES.map((k) => (
                  <button key={k.soort} type="button" className="knop-secundair" onClick={() => setKeuze(k)}>
                    <SoortIcoon soort={k.soort} />{k.naam}
                  </button>
                ))}
              </div>
            </>
          )}
        </Kaart>
      </Stap>
      {keuze && (
        <div className="mt-7">
          {(soort === "LOS" || soort === "BOTW" || soort === "SOTW") && (
            <EventFormulier key={`${soort}-${keuze.metric}`} type={soort} metric={keuze.metric} titel={titel ?? ""} onTitel={setTitel}
              periode={periode ?? standaard} onPeriode={setPeriode} anderen={anderen} standaardPrijzen={standaardPrijzen} />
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

type Keuze = { soort: "LOS" | "BOTW" | "SOTW" | "DROP" | "BINGO" | "STEM"; metric: string; naam: string; item?: string };

const UITLEG: Record<Keuze["soort"], string> = {
  BOTW: "Boss of the Week: meeste kills telt", SOTW: "Skill of the Week: meeste XP telt", DROP: "Spelers leveren screenshots in",
  LOS: "Eigen event: aankondiging en herinnering", BINGO: "Teams vinken items af", STEM: "Leden kiezen wat we doen",
};
const LOSSE_KEUZES: Keuze[] = [
  { soort: "BINGO", metric: "", naam: "Bingo" },
  { soort: "STEM", metric: "", naam: "Stemming" },
  { soort: "DROP", metric: "", naam: "Drop-event" },
  { soort: "LOS", metric: "", naam: "Eigen event" },
];

/** ?soort= en ?metric= uit een link (menu "Nieuw", winnaar van een stemming). Zonder soort: eerst zoeken. */
function keuzeUitLink(v: EventVoorstel): Keuze | null {
  const soort = v.type as Keuze["soort"] | undefined;
  if (soort === "DROP" && v.item) return { soort, metric: "", naam: v.item, item: v.item };
  if (soort === "BOTW" || soort === "SOTW") {
    const lijst = soort === "BOTW" ? BOSSES : SKILLS;
    return v.metric && lijst.includes(v.metric) ? { soort, metric: v.metric, naam: metricLabel(v.metric) } : null;
  }
  if (soort === "LOS" && v.metric && [...BOSSES, ...SKILLS].includes(v.metric)) return { soort, metric: v.metric, naam: metricLabel(v.metric) };
  return LOSSE_KEUZES.find((k) => k.soort === soort) ?? null;
}
